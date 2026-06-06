/**
 * Markdown生成器
 * 以 IIFE 方式注入，通过 window.__ACE__ 暴露 MarkdownGenerator 类
 */
;(function () {
	const ACE = window.__ACE__ || {}

	/**
	 * Markdown生成器类
	 */
	ACE.MarkdownGenerator = class MarkdownGenerator {
		constructor() {
			this.content = ''
		}

		generate(data) {
			this.content = ''

			this._addYamlFrontMatter(data.url, data.platform)
			this._addTitle(data.title)

			data.conversations.forEach((conv, index) => {
				this._addConversation(conv)
				if (index < data.conversations.length - 1) {
					this._addHorizontalRule()
				}
			})

			return ACE.cleanupNewlines(this.content)
		}

		_addYamlFrontMatter(url, platform) {
			const now = new Date()
			const year = now.getFullYear()
			const month = String(now.getMonth() + 1).padStart(2, '0')
			const day = String(now.getDate()).padStart(2, '0')
			const hour = String(now.getHours()).padStart(2, '0')
			const minute = String(now.getMinutes()).padStart(2, '0')
			const created = year + '-' + month + '-' + day + ' ' + hour + ':' + minute

			this.content += '---\n'
			if (url) this.content += 'url: ' + url + '\n'
			this.content += 'created: ' + created + '\n'
			if (platform) this.content += '\u5E73\u53F0: ' + platform + '\n'
			this.content += '---\n\n'
		}

		_addTitle(title) {
			const sanitized = ACE.sanitizeFilename(title, 100)
			this.content += '# ' + sanitized + '\n\n'
		}

		_addConversation(conversation) {
			this.content += '## ' + conversation.question + '\n\n'

			const answer = conversation.answer

			if (answer.thinking) {
				this._addSection('\u601D\u8003\u8FC7\u7A0B', answer.thinking)
			}

			if (answer.search) {
				this._addSection('\u641C\u7D22\u7ED3\u679C', answer.search)
			}

			if (answer.thinking || answer.search) {
				this._addHorizontalRule()
			}

			if (answer.content) {
				const decodedContent = ACE.decodeHtmlEntities(answer.content.trim())
				this.content += decodedContent + '\n\n'
			}

			if (answer.codeBlocks && answer.codeBlocks.length > 0) {
				this._addCodeBlocks(answer.codeBlocks)
			}
		}

		_addSection(title, content) {
			if (!content) return
			const decodedContent = ACE.decodeHtmlEntities(content.trim())
			this.content += '### ' + title + '\n\n' + decodedContent + '\n\n'
		}

		_addCodeBlocks(codeBlocks) {
			codeBlocks.forEach((codeBlock) => {
				this._addCodeBlock(codeBlock.code, codeBlock.language)
			})
		}

		_addCodeBlock(code, language) {
			if (!language) language = ''
			const decodedCode = ACE.decodeHtmlEntities(code.trim())
			this.content += '```' + language + '\n' + decodedCode + '\n```\n\n'
		}

		_addHorizontalRule() {
			this.content += '---\n\n'
		}
	}

	/** 创建全局生成器实例 */
	ACE.markdownGenerator = new ACE.MarkdownGenerator()
})()
