/**
 * 平台选择器配置
 * 以 IIFE 方式注入，通过 window.__ACE__ 暴露 API
 */
;(function () {
	const ACE = (window.__ACE__ = window.__ACE__ || {})

	/**
	 * 【硬性要求】新增平台只需修改本文件 + manifest.json
	 *
	 * 每个平台只需定义：
	 * - name: 平台名称
	 * - urlPatterns: URL匹配规则
	 * - selectors: DOM选择器
	 * - features: 可选的功能开关
	 */

	/**
	 * DeepSeek 平台配置
	 *
	 * 选择器策略：优先使用稳定类名（.ds-markdown 等），
	 * 对哈希类名使用多级回退模式，提升前端升级后的兼容性。
	 */
	const deepseekConfig = {
		name: 'DeepSeek',
		urlPatterns: ['deepseek.com', 'deepseek.ai'],
		selectors: {
			// conversation 容器：以 .ds-markdown 为锚点向上查找的公共祖先
			// 通过 deepseekContainerExtraction 特性自动推导，不需硬编码
			conversation: null,
			// 标题：多级回退
			title: '.f8d1e4c0, [class*="title"]',
			// 问题：多级回退 — 哈希类名 + 结构性选择器
			question: ['._9663006', '[class*="user"]', 'div[class*="question"]', '.user-message'].join(
				', '
			),
			// 答案：稳定锚点 .ds-markdown 向上回溯
			answer: '.ds-markdown',
			thinking: '.ds-think-content, ._74c0879, [class*="think"]',
			search: '.a6d716f5.db5991dd, [class*="search"]',
			markdownBlock: '.ds-markdown',
			codeBlock: '.md-code-block',
			codeLanguage: '.md-code-block-infostring',
		},

		features: {
			hasThinking: true,
			hasSearch: true,
			hasCodeBlocks: true,
			removeThinkingBeforeContent: true,
			searchKeyword: '网页',
			// ★ 关键：以 answer（.ds-markdown）为锚点，向上查找 turn 容器，
			//    在容器内找 question，避免扁平 index 配对导致的截断/错位
			deepseekContainerExtraction: true,
		},
	}

	/**
	 * DeepSeek API 数据提取层
	 * 通过官方 API GET /api/v0/chat/history_messages 获取完整结构化数据。
	 *
	 * 链路由 background.ts 中的 async executeScript 触发：
	 *   tryExtract() → 成功返回 { title, conversations } → Markdown 生成
	 *                → 失败返回 null → 回退 DOM 提取 (extractUnifiedData)
	 *
	 * 相比 DOM 提取的优势：
	 *   - 通过 parent_id 链表重建完整对话树（不受 CSS 选择器升级影响）
	 *   - thinking_content 完整提取（DOM 中仅可见部分）
	 *   - files 附件自动标注为 [文件: xxx]
	 *   - status === "FINISHED" 自动过滤未完成消息
	 */
	const deepseekApi = {
		/**
		 * 从 URL 提取 chat_session_id
		 * URL 格式: https://chat.deepseek.com/a/chat/s/{uuid}
		 */
		extractConversationId() {
			const match = window.location.href.match(/\/a\/chat\/s\/([a-f0-9-]+)/)
			if (!match) return null
			return match[1]
		},

		/**
		 * 从 localStorage 获取 userToken（用于 Bearer 认证）
		 */
		getUserToken() {
			try {
				const raw = localStorage.getItem('userToken')
				if (!raw) return null
				return JSON.parse(raw)?.value || null
			} catch {
				return null
			}
		},

		/**
		 * 调用 DeepSeek API 获取完整聊天历史
		 */
		async fetchChatHistory(chatSessionId) {
			const token = this.getUserToken()
			if (!token) throw new Error('无法获取 DeepSeek Token，请确保已登录')

			const url = `https://chat.deepseek.com/api/v0/chat/history_messages?chat_session_id=${chatSessionId}&cache_version=0`

			const response = await fetch(url, {
				method: 'GET',
				credentials: 'include',
				headers: {
					'Content-Type': 'application/json',
					Authorization: `Bearer ${token}`,
				},
			})

			if (!response.ok) {
				throw new Error(`DeepSeek API 返回 ${response.status}: ${response.statusText}`)
			}

			return response.json()
		},

		/**
		 * 将 API 响应转换为与 extractUnifiedData 兼容的统一格式
		 *
		 * API 响应结构:
		 * {
		 *   data: {
		 *     biz_data: {
		 *       chat_session: { title, current_message_id, ... },
		 *       chat_messages: [
		 *         { message_id, parent_id, role, content, thinking_content,
		 *           status, inserted_at, files: [{ file_name }] }
		 *       ]
		 *     }
		 *   }
		 * }
		 */
		convertToMessages(apiData, chatSessionId) {
			const messages = apiData.data?.biz_data?.chat_messages || []
			const session = apiData.data?.biz_data?.chat_session

			if (messages.length === 0) {
				return { title: '', conversations: [], source: 'api' }
			}

			// 1. 建立 message_id → message 映射
			const map = new Map()
			for (const msg of messages) {
				map.set(msg.message_id, msg)
			}

			// 2. 从 current_message_id 沿 parent_id 回溯到根，重建完整对话树
			const chain = []
			let currentId = session?.current_message_id
			while (currentId) {
				const msg = map.get(currentId)
				if (!msg) break
				chain.push(msg)
				currentId = msg.parent_id
			}
			chain.reverse() // 恢复时间正序

			// 3. 转换为统一 conversations 格式
			//    answer 必须是对象 { content, thinking, search, codeBlocks }，
			//    与 extractUnifiedData / _processAnswer 输出格式一致。
			//    注意：answer 不能是 string！否则 markdown-generator 访问
			//    answer.search 时会取到 String.prototype.search 原生函数（truthy），
			//    导致 content.trim is not a function 崩溃。
			const conversations = []
			for (const msg of chain) {
				// 只导出已完成的消息
				if (msg.status !== 'FINISHED') continue

				const isUser = msg.role === 'USER'

				let content = ''
				let thinking = ''

				// thinking_content → 思考过程（仅 assistant 角色有）
				if (!isUser && msg.thinking_content?.trim()) {
					thinking = msg.thinking_content.trim()
				}

				// content → 主内容
				if (msg.content?.trim()) {
					content = msg.content.trim()
				}

				// files → 附件标记（仅 user 角色有上传文件）
				if (isUser && msg.files?.length > 0) {
					const fileMarks = msg.files.map((f) => `[文件: ${f.file_name}]`).join('\n')
					content = fileMarks + (content ? '\n\n' + content : '')
				}

				conversations.push({
					question: isUser ? content : '',
					answer: isUser
						? { content: '', thinking: '', search: '', codeBlocks: [] }
						: { content, thinking, search: '', codeBlocks: [] },
				})
			}

			return {
				title: session?.title || '',
				conversations,
				source: 'api',
			}
		},

		/**
		 * 主入口：尝试通过 API 获取完整数据
		 * 成功 → 返回 { title, conversations }
		 * 失败 → 返回 null（触发 DOM 回退路径）
		 */
		async tryExtract() {
			try {
				const sessionId = this.extractConversationId()
				if (!sessionId) return null

				const apiData = await this.fetchChatHistory(sessionId)
				if (!apiData?.data?.biz_data?.chat_messages) return null

				const result = this.convertToMessages(apiData, sessionId)
				console.log(
					`[ACE] DeepSeek API: extracted ${result.conversations.length} conversations` +
						(result.title ? ` — "${result.title}"` : '')
				)
				return result
			} catch (e) {
				console.warn('[ACE] DeepSeek API extraction failed, falling back to DOM:', e.message)
				return null
			}
		},
	}

	// 挂载到 ACE 全局对象（供 background.ts 调用）
	ACE.deepseekApi = deepseekApi

	/**
	 * YuanBao AI 平台配置
	 *
	 * DOM 结构更新：2026-05-21
	 * 元宝升级到 deepsearch 组件体系，旧 reasoner 组件已废弃。
	 * - thinking: .hyc-component-reasoner__think → .hyc-component-deepsearch-cot__think
	 * - search: 搜索结果已整合进 thinking 流程，不再有独立 search-list 容器
	 * - markdownBlock: .hyc-component-reasoner__text → .hyc-common-markdown
	 * - title: header 只显示 bot 名 "元宝"，改用 first question 作为标题
	 */
	const yuanbaoConfig = {
		name: 'YuanBao AI',
		urlPatterns: ['yuanbao.tencent.com'],
		selectors: {
			conversation: null,
			title: '.agent-dialogue__content--common__header',
			question: '.agent-chat__bubble--human',
			answer: '.agent-chat__bubble--ai',
			thinking: '.hyc-component-deepsearch-cot__think, .hyc-component-reasoner__think',
			search: '', // 搜索结果已整合进 thinking 流程
			markdownBlock: '.hyc-common-markdown', // 新通用 markdown 渲染组件
			codeBlock: '.hyc-common-markdown__code pre.hyc-common-markdown__code-lan',
			codeLanguage: '.hyc-common-markdown__code__hd__l',
			cleanupSelectors: [
				'.hyc-common-markdown__sup',
				'sup',
				'[class*="video"]',
				'[class*="card-box"]',
				'.hyc-component-deepsearch-cot__think__content__item__docs', // 搜索引用列表（已嵌入 thinking）
			],
		},

		features: {
			hasThinking: true,
			hasSearch: false, // 搜索已整合进 thinking 流程
			hasCodeBlocks: true,
			titleFromFirstQuestion: true, // header 只显示 "元宝"，改用 first question
			searchWithLinks: false,
		},
	}

	/**
	 * ChatGPT 平台配置
	 */
	const chatgptConfig = {
		name: 'ChatGPT',
		urlPatterns: ['chatgpt.com'],
		selectors: {
			conversation: null, // ChatGPT 的 turn 容器按角色拆开，不适合作为成对问答容器
			title: null,
			turn: '[data-turn]',
			question: '[data-turn="user"]',
			answer: '[data-turn="assistant"]',
			thinking: null,
			markdownBlock: '.markdown.prose, .markdown',
		},

		features: {
			hasCodeBlocks: true,
			titleFromFirstQuestion: true, // 用第一个问题作为标题
			pairByTurns: true,
		},
	}

	/**
	 * Doubao 平台配置
	 */
	const doubaoConfig = {
		name: 'Doubao',
		urlPatterns: ['doubao.com'],
		selectors: {
			conversation: null,
			title: 'div.group\\/title',
			question: 'div[class*="send-msg-bubble"], div[class*="bg-g-send-msg-bubble-bg"]',
			answer: 'div[class*="conversation-page-message-host"]',
			thinking: null,
			markdownBlock: 'div[class*="conversation-page-message-host"]', // 回答内容容器
			search: '', // 豆包暂无搜索结果独立区块
			cleanupSelectors: [
				'div[class*="send-msg-bubble"]', // 去掉嵌在回答宿主中的提问气泡
				'div[class*="message-action-bar"]',
				'div[class*="entry-btn-title"]',
				'div[class*="container-Uxvbjy"]', // 空行容器
				'div[class*="md-box-line-break"]', // 行断裂容器
				'div[class*="wrapper-GYqxgQ"]', // 包装容器
			],
		},

		features: {
			hasSearch: false,
			titleFromFirstQuestion: true,
			useTextContent: false,
		},
	}

	/**
	 * Gemini 平台配置
	 */
	const geminiConfig = {
		name: 'Gemini',
		urlPatterns: ['gemini.google.com'],
		selectors: {
			conversation: '.conversation-container',
			title: '.conversation-title-container',
			question: '.user-query-container',
			answer: '.response-container',
			thinking: null,
			markdownBlock: '.markdown',
		},

		features: {
			// Gemini 最简单，只需要基本的内容提取
		},
	}

	/**
	 * Grok 平台配置
	 */
	const grokConfig = {
		name: 'Grok',
		urlPatterns: ['grok.com'],
		selectors: {
			conversation: null,
			title: null,
			question: '[data-testid="user-message"]',
			answer: '[data-testid="assistant-message"]',
			thinking: null,
			markdownBlock: '.response-content-markdown',
			cleanupSelectors: ['button', 'svg', '.inline-media-container', '[data-testid*="action"]'],
		},

		features: {
			titleFromFirstQuestion: true,
		},
	}

	/**
	 * Kimi 平台配置
	 */
	const kimiConfig = {
		name: 'Kimi',
		urlPatterns: ['kimi.com', 'moonshot.cn'],
		selectors: {
			conversation: null,
			title: null,
			question: '.user-content',
			answer:
				'.chat-content-item.chat-content-item-assistant .markdown-container, .markdown-body .markdown-container, [class*="assistant"] .markdown-container',
			thinking: null,
			markdownBlock: null, // Kimi usually has markdown-container
		},

		features: {},
	}

	// ===== 导出到全局命名空间 =====

	const SELECTORS = {
		deepseek: deepseekConfig,
		yuanbao: yuanbaoConfig,
		chatgpt: chatgptConfig,
		doubao: doubaoConfig,
		gemini: geminiConfig,
		grok: grokConfig,
		kimi: kimiConfig,
	}

	function getPlatformConfig(url) {
		for (const [platformKey, config] of Object.entries(SELECTORS)) {
			for (const pattern of config.urlPatterns) {
				if (url.includes(pattern)) {
					return {
						key: platformKey,
						...config,
					}
				}
			}
		}
		return null
	}

	function extractUnifiedData(url) {
		const platformConfig = getPlatformConfig(url)

		if (!platformConfig) {
			throw new Error('Unsupported website')
		}

		const { key: platformKey, name, selectors, features = {} } = platformConfig
		const conversations = []

		let title = `${platformKey}-chat`
		if (selectors.title) {
			const titleEl = document.querySelector(selectors.title)
			title = titleEl?.textContent?.trim() || title
		}

		// 1. 优先尝试使用嵌套模式 (Conversation Item)
		if (selectors.conversation) {
			const items = document.querySelectorAll(selectors.conversation)
			if (items.length > 0) {
				items.forEach((item) => {
					const questionEl = item.querySelector(selectors.question)
					const answerBlock = item.querySelector(selectors.answer)

					if (questionEl && answerBlock) {
						const question = questionEl.textContent?.trim() || ''
						const answer = _processAnswer(answerBlock, selectors, features)
						conversations.push({ question, answer })
					}
				})
			}
		}

		// 1.5. DeepSeek 容器提取模式：以 .ds-markdown 为锚点回溯查找 turn 容器
		if (conversations.length === 0 && features.deepseekContainerExtraction) {
			const answerAnchors = document.querySelectorAll(selectors.answer) // .ds-markdown 元素列表
			const processedContainers = new Set()

			for (const anchor of answerAnchors) {
				// 向上查找 turn 容器（3-8 级祖先，避免爬到整个页面容器）
				let container = anchor.parentElement
				let levels = 0
				while (container && levels < 8) {
					const containerTag = container.tagName.toLowerCase()
					const containerClass = container.className || ''

					// 跳过太小的内联容器和太大的页面级容器
					const isTooSmall = ['span', 'a', 'code', 'pre', 'em', 'strong', 'p'].includes(
						containerTag
					)
					const isTooLarge =
						containerClass.includes('main') ||
						containerClass.includes('app') ||
						containerClass.includes('root') ||
						containerTag === 'body' ||
						containerTag === 'html'

					if (!isTooSmall && !isTooLarge && container.children.length >= 1) {
						// 在容器内查找 question
						const questionSel = selectors.question
						const questionEl = container.querySelector(questionSel)

						if (questionEl) {
							// 避免同一个容器被处理多次
							if (processedContainers.has(container)) break
							processedContainers.add(container)

							const question = questionEl.textContent?.trim() || ''
							// answerBlock 是 .ds-markdown 所在的完整回答区域
							const answerBlock =
								anchor.closest('[class*="43c05b5"]') ||
								anchor.closest('[class*="4f9bf79"]') ||
								anchor.parentElement
							const answer = _processAnswer(answerBlock, selectors, features)
							if (question || answer.content) {
								conversations.push({ question, answer })
							}
							break
						}
					}
					container = container.parentElement
					levels++
				}
			}

			if (conversations.length > 0) {
				console.log(
					`[ACE] DeepSeek container extraction: found ${conversations.length} conversations`
				)
			}
		}

		// 2. 如果没有找到 items 或没配置 conversation 选择器，回退到扁平模式 (Flat Mode)
		if (conversations.length === 0) {
			if (features.pairByTurns && selectors.turn) {
				const pairedTurns = _extractConversationsByTurns(selectors, features)
				conversations.push(...pairedTurns)

				if (features.titleFromFirstQuestion && !selectors.title) {
					title = pairedTurns[0]?.question?.substring(0, 50) || title
				}
			} else {
				const questions = document.querySelectorAll(selectors.question)
				const answers = document.querySelectorAll(selectors.answer)
				const count = Math.min(questions.length, answers.length)

				if (features.titleFromFirstQuestion && !selectors.title) {
					title = questions[0]?.textContent?.trim().substring(0, 50) || title
				}

				for (let i = 0; i < count; i++) {
					const question = questions[i]?.textContent?.trim() || ''
					const answerBlock = answers[i]
					const answer = _processAnswer(answerBlock, selectors, features)
					conversations.push({ question, answer })
				}
			}
		}

		return { title, conversations, platform: name, url }
	}

	function _extractConversationsByTurns(selectors, features) {
		const turns = Array.from(document.querySelectorAll(selectors.turn))
		const conversations = []
		let pendingQuestion = ''

		turns.forEach((turn) => {
			const role = turn.getAttribute('data-turn')
			if (role === 'user') {
				const question = _extractQuestionText(turn)
				if (question) pendingQuestion = question
				return
			}

			if (role === 'assistant') {
				const answer = _processAnswer(turn, selectors, features)
				const hasMeaningfulContent =
					answer.content ||
					answer.thinking ||
					answer.search ||
					(answer.codeBlocks && answer.codeBlocks.length > 0)

				if (pendingQuestion && hasMeaningfulContent) {
					conversations.push({ question: pendingQuestion, answer })
					pendingQuestion = ''
				}
			}
		})

		return conversations
	}

	function _extractQuestionText(questionBlock) {
		const candidates = ['.whitespace-pre-wrap', '[dir="auto"]', 'p', 'div']

		for (const selector of candidates) {
			const element = questionBlock.querySelector(selector)
			const text = element?.textContent?.trim()
			if (text) return text
		}

		return questionBlock.textContent?.trim() || ''
	}

	function _processAnswer(answerBlock, selectors, features) {
		const answer = {}

		if (features.hasThinking && selectors.thinking) {
			answer.thinking = _extractThinking(answerBlock, selectors)
		}

		if (features.hasSearch && selectors.search) {
			if (features.searchWithLinks) {
				answer.search = _extractSearchWithLinks(answerBlock, selectors)
			} else if (features.searchAsText) {
				answer.search = answerBlock.querySelector(selectors.search)?.textContent?.trim() || ''
			} else {
				answer.search = _extractSearch(answerBlock, selectors, features)
			}
		}

		let contentBlock = answerBlock
		if (features.removeThinkingBeforeContent && selectors.thinking) {
			const clone = answerBlock.cloneNode(true)
			clone.querySelectorAll(selectors.thinking).forEach((el) => el.remove())
			contentBlock = clone
		}

		if (features.useTextContent) {
			answer.content = contentBlock.textContent.trim()
		} else {
			answer.content = _extractContent(contentBlock, selectors)
		}

		if (features.hasCodeBlocks && selectors.codeBlock) {
			answer.codeBlocks = _extractCodeBlocks(contentBlock, selectors)
		}

		return answer
	}

	function _extractThinking(answerBlock, selectors) {
		const thinking = answerBlock.querySelector(selectors.thinking)
		if (!thinking) return ''
		const paragraphs = thinking.querySelectorAll('p')
		if (paragraphs.length === 0) return thinking.textContent.trim()
		return Array.from(paragraphs)
			.map((p) => p.textContent.trim())
			.filter(Boolean)
			.join('\n')
	}

	function _extractSearch(answerBlock, selectors, features) {
		const search = answerBlock.querySelector(selectors.search)
		if (!search) return ''
		const searchText = search.textContent.trim()
		if (!searchText) return ''
		if (features.searchKeyword && !searchText.includes(features.searchKeyword)) return ''
		return searchText
	}

	function _extractSearchWithLinks(answerBlock, selectors) {
		const search = answerBlock.querySelector(selectors.search)
		if (!search || !search.textContent.trim()) return ''

		let content = ''

		const header = search.querySelector('.hyc-card-box-search-ref__content__header')
		if (header) {
			content += header.textContent.trim() + '\n'
		}

		const references = search.querySelectorAll('ul li.hyc-card-box-search-ref-content-detail')
		references.forEach((ref, index) => {
			const title = ref.getAttribute('data-title')
			const url = ref.getAttribute('data-url')
			content += `${index + 1}. [${title}](${url})\n`
		})

		return content.trim()
	}

	function _extractContent(answerBlock, selectors) {
		if (!selectors.markdownBlock) {
			return answerBlock.textContent.trim()
		}

		// querySelectorAll 不匹配元素自身。当 answer 和 markdownBlock 选择器相同时
		//（如豆包的 flow-markdown-body），需要额外检查 answerBlock 本身。
		const descendantBlocks = Array.from(answerBlock.querySelectorAll(selectors.markdownBlock))
		const selfMatch = answerBlock.matches(selectors.markdownBlock) ? [answerBlock] : []
		const markdownBlocks = [...selfMatch, ...descendantBlocks]

		if (markdownBlocks.length === 0) return ''

		const parts = markdownBlocks
			.map((block) => _processMarkdownBlock(block, selectors))
			.filter(Boolean)

		return parts.join('\n\n').trim()
	}

	function _processMarkdownBlock(markdownBlock, selectors) {
		const cleanupSelectors = selectors.cleanupSelectors || []
		const block = markdownBlock.cloneNode(true)

		cleanupSelectors.forEach((sel) => {
			block.querySelectorAll(sel).forEach((el) => el.remove())
		})

		if (selectors.codeBlock) {
			block.querySelectorAll(selectors.codeBlock).forEach((el) => el.remove())
		}

		let content = ''

		block.childNodes.forEach((node) => {
			const html = node.outerHTML || node.textContent
			if (html) {
				content += _htmlToMarkdown(html)
				content += '\n'
			}
		})

		return content.trim()
	}

	function _extractCodeBlocks(answerBlock, selectors) {
		const codeBlocks = []
		const codeElements = answerBlock.querySelectorAll(selectors.codeBlock)

		codeElements.forEach((codeElement) => {
			let language = ''
			if (selectors.codeLanguage) {
				const languageEl =
					codeElement.querySelector(selectors.codeLanguage) ||
					codeElement.closest('*')?.querySelector(selectors.codeLanguage) ||
					answerBlock.querySelector(selectors.codeLanguage)
				language = languageEl ? languageEl.textContent.trim() : ''
			}

			const code =
				codeElement.querySelector('pre')?.textContent ||
				codeElement.querySelector('code')?.textContent ||
				codeElement.textContent

			if (code && code.trim()) {
				codeBlocks.push({ language, code: code.trim() })
			}
		})

		return codeBlocks
	}

	function _htmlToMarkdown(html) {
		if (!html) return ''

		// 1. 尝试使用 Turndown (如果已注入)
		if (typeof window.TurndownService !== 'undefined') {
			try {
				const turndownService = new window.TurndownService({
					headingStyle: 'atx',
					codeBlockStyle: 'fenced',
					emDelimiter: '*',
				})

				if (typeof window.turndownPluginGfm !== 'undefined') {
					turndownService.use(window.turndownPluginGfm.gfm)
				}

				// 清理不需要的标签
				const parser = new DOMParser()
				const doc = parser.parseFromString(html, 'text/html')
				const body = doc.body
				const unwanted = body.querySelectorAll(
					'script, style, svg, button, input, select, textarea'
				)
				unwanted.forEach((el) => el.remove())

				return turndownService.turndown(body)
			} catch (e) {
				console.error('Turndown conversion failed:', e)
				// Fallback to custom implementation
			}
		}

		// 2. 自定义兜底实现
		const parser = new DOMParser()
		const doc = parser.parseFromString(html, 'text/html')
		const body = doc.body

		function processNode(node) {
			if (node.nodeType === Node.TEXT_NODE) {
				return node.textContent
			}

			if (node.nodeType !== Node.ELEMENT_NODE) {
				return ''
			}

			let content = ''
			node.childNodes.forEach((child) => {
				content += processNode(child)
			})

			const tagName = node.tagName.toLowerCase()

			switch (tagName) {
				case 'h1':
					return `# ${content}\n\n`
				case 'h2':
					return `## ${content}\n\n`
				case 'h3':
					return `### ${content}\n\n`
				case 'h4':
					return `#### ${content}\n\n`
				case 'h5':
					return `##### ${content}\n\n`
				case 'h6':
					return `###### ${content}\n\n`

				case 'p':
					return `${content}\n\n`
				case 'br':
					return '\n'
				case 'hr':
					return '---\n\n'
				case 'div':
					return `${content}\n`

				case 'strong':
				case 'b':
					return `**${content}**`
				case 'em':
				case 'i':
					return `*${content}*`

				case 'code':
					if (node.parentElement && node.parentElement.tagName.toLowerCase() === 'pre') {
						return content
					}
					return `\`${content}\``

				case 'pre': {
					const langClass = node.querySelector('code')?.className || ''
					const langMatch = langClass.match(/language-(\w+)/)
					const lang = langMatch ? langMatch[1] : ''
					return `\n\`\`\`${lang}\n${content.trim()}\n\`\`\`\n\n`
				}

				case 'ul':
					return `${content}\n`
				case 'ol':
					return `${content}\n`
				case 'li': {
					const parentTag = node.parentElement ? node.parentElement.tagName.toLowerCase() : 'ul'
					const prefix = parentTag === 'ol' ? '1. ' : '- '
					return `${prefix}${content}\n`
				}

				case 'a': {
					const href = node.getAttribute('href')
					return href ? `[${content}](${href})` : content
				}

				case 'blockquote':
					return `> ${content.trim().replace(/\n/g, '\n> ')}\n\n`

				default:
					return content
			}
		}

		let markdown = processNode(body)
		markdown = markdown.replace(/\n{3,}/g, '\n\n').trim()

		markdown = markdown
			.replace(/&lt;/g, '<')
			.replace(/&gt;/g, '>')
			.replace(/&amp;/g, '&')
			.replace(/&quot;/g, '"')
			.replace(/&nbsp;/g, ' ')

		return markdown
	}

	// Expose on window.__ACE__
	ACE.SELECTORS = SELECTORS
	ACE.getPlatformConfig = getPlatformConfig
	ACE.extractUnifiedData = extractUnifiedData
})()
