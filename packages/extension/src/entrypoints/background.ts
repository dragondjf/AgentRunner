import { handlePageControlMessage } from '@/agent/RemotePageController.background'
import { handleTabControlMessage, setupTabEventsPort } from '@/agent/TabsController.background'
import {
	initSingleFileBridge,
	initSingleFileListener,
	onTabRemoved,
	savePageAsHTML,
} from '@/singlefile'

// ── WebRecorder state (per-window recording state and steps) ──

interface WebRecorderStep {
	title: string
	screenshot: string
}

interface WebRecorderWindowState {
	isRecording: boolean
	currentTabId: number | null
	steps: WebRecorderStep[]
}

const webRecorderWindows = new Map<number, WebRecorderWindowState>()

// Sidepanel connection tracking (multiple sidepanels in multiple windows)
let sidepanelConnected = false
const sidepanelConnections = new Map<chrome.runtime.Port, number>()

function getWindowState(windowId: number): WebRecorderWindowState {
	if (!webRecorderWindows.has(windowId)) {
		webRecorderWindows.set(windowId, { isRecording: false, currentTabId: null, steps: [] })
	}
	return webRecorderWindows.get(windowId)!
}

function cleanupWindowRecording(windowId: number) {
	const state = webRecorderWindows.get(windowId)
	if (state && state.isRecording && state.currentTabId) {
		chrome.tabs.sendMessage(state.currentTabId, { action: 'stopRecording' }).catch(() => {})
	}
	// Cleanup content scripts on all tabs
	chrome.tabs.query({ windowId }, (tabs) => {
		tabs.forEach((tab) => {
			chrome.tabs.sendMessage(tab.id!, { action: 'cleanupOnPanelClose' }).catch(() => {})
		})
	})
	webRecorderWindows.delete(windowId)
}

// ── WebRecorder message handlers ──

async function handleWebRecorderMessage(
	message: any,
	_sender: chrome.runtime.MessageSender,
	sendResponse: (response?: any) => void
): Promise<boolean> {
	try {
		switch (message.action) {
			case 'startRecording': {
				const state = getWindowState(message.windowId)
				state.isRecording = true
				state.steps = []

				// Get active tab, inject scripts, and activate content script recording
				try {
					const tabs = await chrome.tabs.query({ active: true, windowId: message.windowId })
					if (tabs[0]?.id) {
						const tabId = tabs[0].id
						state.currentTabId = tabId
						console.log('[WebRecorder] Injecting scripts into tab', tabId, tabs[0].url)

						// Programmatic injection (guarantees injection even if page was open before ext reload)
						await chrome.scripting
							.executeScript({
								target: { tabId, allFrames: false },
								files: [
									'webrecorder/bundles/zip-utils.min.js',
									'webrecorder/bundles/content.min.js',
								],
							})
							.catch(() => {
								// Silently ignore — content script may already be injected
							})

						// Send startRecording to content script to activate click handlers
						chrome.tabs.sendMessage(tabId, { action: 'startRecording' }).catch(() => {
							console.warn('[WebRecorder] Failed to send startRecording to tab', tabId)
						})
					}
				} catch {
					// Extension may not have scripting permission for this page
				}

				sendResponse({ success: true })
				return true
			}

			case 'stopRecording': {
				const state = getWindowState(message.windowId)
				state.isRecording = false

				// Stop recording in content script
				if (state.currentTabId) {
					chrome.tabs.sendMessage(state.currentTabId, { action: 'stopRecording' }).catch(() => {})
					state.currentTabId = null
				}

				sendResponse({ success: true })
				return true
			}

			case 'getRecordingState': {
				const state = getWindowState(message.windowId)
				sendResponse({ isRecording: state.isRecording, windowId: message.windowId })
				return true
			}

			case 'requestScreenshot': {
				const dataUrl = await chrome.tabs.captureVisibleTab(_sender.tab?.windowId, {
					format: 'png',
				})
				sendResponse({ dataUrl })
				return true
			}

			case 'openInNewTab': {
				await chrome.tabs.create({ url: message.url })
				sendResponse({ success: true })
				return true
			}

			case 'getGitHubConfig': {
				const result = await chrome.storage.sync.get(['githubConfig'])
				sendResponse({ githubConfig: result.githubConfig || {} })
				return true
			}

			case 'setGitHubConfig': {
				await chrome.storage.sync.set({ githubConfig: message.config })
				sendResponse({ success: true })
				return true
			}

			case 'getGitHubToggleState': {
				const result = await chrome.storage.sync.get(['githubToggleEnabled'])
				sendResponse({ enabled: result.githubToggleEnabled || false })
				return true
			}

			case 'setGitHubToggleState': {
				await chrome.storage.sync.set({ githubToggleEnabled: message.enabled })
				sendResponse({ success: true })
				return true
			}

			case 'getWindowSteps': {
				const state = getWindowState(message.windowId)
				sendResponse({ steps: state.steps, stepCount: state.steps.length })
				return true
			}

			case 'updateWindowSteps': {
				const state = getWindowState(message.windowId)
				state.steps = message.steps || []
				sendResponse({ success: true })
				return true
			}

			case 'clearWindowSteps': {
				const state = getWindowState(message.windowId)
				state.steps = []
				sendResponse({ status: 'done' })
				return true
			}

			case 'captureScreenshot': {
				const state = getWindowState(_sender.tab?.windowId || 0)

				// Guard: only accept screenshots when recording
				if (!state.isRecording) {
					sendResponse({ status: 'not_recording' })
					return true
				}

				console.log('[WebRecorder] captureScreenshot from', _sender.tab?.url)
				const data = message.data
				if (!data) {
					sendResponse({ status: 'error', message: 'No capture data' })
					return true
				}

				if (data.isDomHighlight && data.screenshot) {
					// DOM highlight screenshot — use provided dataUrl directly
					const stepIndex = state.steps.length + 1
					const title = `第${stepIndex}步: ${data.title || '高亮元素截取'}`
					state.steps.push({ title, screenshot: data.screenshot })
					console.log('[WebRecorder] step saved:', title, '| total:', state.steps.length)
					sendResponse({ status: 'done', stepCount: state.steps.length })
				} else {
					// Normal screenshot — capture visible tab
					const dataUrl = await chrome.tabs.captureVisibleTab(_sender.tab?.windowId, {
						format: 'png',
					})
					const stepIndex = state.steps.length + 1
					const title = data.title ? `第${stepIndex}步: ${data.title}` : `第${stepIndex}步`
					state.steps.push({ title, screenshot: dataUrl })
					console.log('[WebRecorder] step saved:', title, '| total:', state.steps.length)
					sendResponse({ status: 'done', stepCount: state.steps.length })
				}
				return true
			}

			case 'captureVisibleTab': {
				const dataUrl = await chrome.tabs.captureVisibleTab(_sender.tab?.windowId, {
					format: 'png',
					quality: 100,
				})
				sendResponse({ screenshot: dataUrl })
				return true
			}

			case 'downloadFile': {
				const { dataUrl, filename } = message.data || {}
				if (!dataUrl || !filename) {
					sendResponse({ success: false, error: 'Missing dataUrl or filename' })
					return true
				}
				await chrome.downloads.download({
					url: dataUrl,
					filename,
					saveAs: false,
				})
				sendResponse({ success: true })
				return true
			}

			case 'ping': {
				sendResponse({ status: 'alive' })
				return true
			}

			case 'AI_CHAT_EXPORT': {
				handleAiChatExport(sendResponse)
				return true // async, keep channel open
			}

			default:
				return false // not a webrecorder message
		}
	} catch (error: any) {
		console.error('[WebRecorder] Error handling message:', message.action, error)
		sendResponse({
			status: 'error',
			error: error?.message || String(error),
		})
		return true
	}
}

// ── AI Chat Exporter Port connections (for progress callbacks) ──
const aiChatExportPorts = new Map<string, chrome.runtime.Port>()

/**
 * AI Chat Exporter — export current tab's AI conversation as Markdown
 * Supports both legacy sendResponse mode and Port-based progress callbacks.
 */
async function handleAiChatExport(
	sendResponseOrPort: ((response?: any) => void) | chrome.runtime.Port
) {
	// Determine mode: Port-based (has postMessage) vs legacy message-based
	const isPort = typeof (sendResponseOrPort as any).postMessage === 'function'
	const port = isPort ? (sendResponseOrPort as chrome.runtime.Port) : null
	const sendResponse = isPort ? null : (sendResponseOrPort as (response?: any) => void)

	/** Send progress through port or no-op for legacy mode */
	const reportProgress = (step: string, progress: number, message: string) => {
		if (port) {
			port.postMessage({ type: 'export_progress', step, progress, message })
		}
	}

	/** Send final result */
	const sendResult = (result: any) => {
		if (port) {
			port.postMessage({ type: 'export_result', ...result })
		} else if (sendResponse) {
			sendResponse(result)
		}
	}

	try {
		const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
		if (!tab || !tab.id) {
			sendResult({ success: false, error: '无法获取当前标签页' })
			return
		}

		// Step 1: Inject all scripts as files (in dependency order)
		//   sanitizer.js → markdown-generator.js → selectors.js
		//   Each exposes APIs on window.__ACE__
		reportProgress('injecting', 10, '正在注入转换脚本...')
		await chrome.scripting.executeScript({
			target: { tabId: tab.id },
			files: [
				'ai-chat-exporter/turndown.js',
				'ai-chat-exporter/turndown-plugin-gfm.js',
				'ai-chat-exporter/sanitizer.js',
				'ai-chat-exporter/markdown-generator.js',
				'ai-chat-exporter/selectors.js',
			],
		})

		// Step 2a: DeepSeek API extraction (async, stores result on window.__ACE__.__apiData__)
		//   executeScript with async func returns Promise that Chrome serializes unreliably.
		//   So we store the API result on window, then read it in a separate sync call.
		reportProgress('extracting', 25, '正在提取对话数据...')
		await chrome.scripting.executeScript({
			target: { tabId: tab.id },
			func: async () => {
				const ACE = (window as any).__ACE__
				if (ACE?.deepseekApi) {
					try {
						const data = await ACE.deepseekApi.tryExtract()
						if (data) {
							ACE.__apiData__ = data
							console.log('[ACE] Using API data:', data.conversations.length, 'conversations')
						}
					} catch (e: any) {
						console.warn('[ACE] API extraction failed:', e.message)
					}
				}
			},
		})

		// Step 2b: Extract data & generate Markdown (sync, reads __apiData__ or falls back to DOM)
		const [result] = await chrome.scripting.executeScript({
			target: { tabId: tab.id },
			func: (url: string) => {
				const ACE = (window as any).__ACE__
				if (!ACE || !ACE.extractUnifiedData) {
					throw new Error('注入脚本未加载成功，请刷新目标页面后重试')
				}

				// ── Read API result (stored by Step 2a) or fall back to DOM ──
				const data = ACE.__apiData__ || ACE.extractUnifiedData(url)
				if (!ACE.__apiData__) {
					console.log('[ACE] Using DOM data:', data.conversations.length, 'conversations')
				}
				// Clean up stored reference
				delete ACE.__apiData__

				const markdown = ACE.markdownGenerator.generate(data)
				const filename = ACE.sanitizeFilename(data.title || 'chat', 50, 'ai-chat')
				return { markdown, filename, conversationCount: data.conversations.length, rawData: data }
			},
			args: [tab.url!],
		})

		if (!result || !result.result) {
			sendResult({ success: false, error: '提取对话数据失败' })
			return
		}

		const { markdown, filename, conversationCount, rawData } = result.result

		// Step 3: Generate Markdown (progress is in-page, simulate here)
		reportProgress('converting', 70, '正在生成 Markdown...')

		// Step 4: Trigger download
		reportProgress('downloading', 90, '正在下载文件...')

		const blob = new Blob([markdown], { type: 'text/markdown' })
		const fileSize = blob.size
		const reader = new FileReader()
		reader.onload = () => {
			chrome.downloads.download({
				url: reader.result as string,
				filename: `${filename}.md`,
				saveAs: false,
			})
		}
		reader.readAsDataURL(blob)

		sendResult({
			success: true,
			filename: `${filename}.md`,
			conversationCount,
			fileSize: formatFileSizeForExport(fileSize),
			markdown,
			rawData,
		})
	} catch (error: any) {
		console.error('[AI Chat Export] Error:', error)
		sendResult({ success: false, error: error?.message || String(error) })
	}
}

/** Format file size for export result */
function formatFileSizeForExport(bytes: number): string {
	if (bytes < 1024) return `${bytes}B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
	return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
}

export default defineBackground(() => {
	console.log('[Background] Service Worker started')

	// tab change events

	setupTabEventsPort()

	// Init SingleFile bridge (handles lazyTimeout, frameTree, fetch messages)
	const removeSingleFileBridge = initSingleFileBridge()

	// Init SingleFile message listener (handles download messages)
	const removeSingleFileListener = initSingleFileListener()

	// Clean up SingleFile state on tab removal
	chrome.tabs.onRemoved.addListener((tabId) => {
		onTabRemoved(tabId)
	})

	// generate user auth token

	chrome.storage.local.get('PageAgentExtUserAuthToken').then((result) => {
		if (result.PageAgentExtUserAuthToken) return

		const userAuthToken = crypto.randomUUID()
		chrome.storage.local.set({ PageAgentExtUserAuthToken: userAuthToken })
	})

	// WebRecorder + AI Chat Exporter port connections (sidepanel → background)
	chrome.runtime.onConnect.addListener((port) => {
		// AI Chat Exporter port
		if (port.name === 'ai-chat-export') {
			const portId = `${Date.now()}-${Math.random()}`
			aiChatExportPorts.set(portId, port)

			port.onMessage.addListener((message) => {
				if (message.action === 'AI_CHAT_EXPORT') {
					// Trigger export with Port-based progress callbacks
					handleAiChatExport(port)
				}
			})

			port.onDisconnect.addListener(() => {
				aiChatExportPorts.delete(portId)
			})
			return
		}

		// WebRecorder sidepanel port
		if (port.name !== 'sidepanel') return

		sidepanelConnected = true

		port.onMessage.addListener((message) => {
			if (message.action === 'setWindowId' && message.windowId) {
				sidepanelConnections.set(port, message.windowId)
				port.postMessage({ action: 'windowIdSet', windowId: message.windowId })
			}
		})

		port.onDisconnect.addListener(() => {
			const windowId = sidepanelConnections.get(port)
			sidepanelConnections.delete(port)

			if (sidepanelConnections.size === 0) {
				sidepanelConnected = false
			}

			// Delayed cleanup: check if the window is still open with another sidepanel
			setTimeout(async () => {
				try {
					let windowStillOpen = false
					if (windowId) {
						try {
							await chrome.windows.get(windowId)
							windowStillOpen = true
						} catch {
							windowStillOpen = false
						}
					}

					if (!windowStillOpen && windowId) {
						cleanupWindowRecording(windowId)
					} else if (windowStillOpen && windowId) {
						// Check if another sidepanel exists for this window
						let hasOtherConnection = false
						for (const [, wId] of sidepanelConnections) {
							if (wId === windowId) {
								hasOtherConnection = true
								break
							}
						}
						if (!hasOtherConnection) {
							cleanupWindowRecording(windowId)
						}
					}
				} catch {
					if (windowId) cleanupWindowRecording(windowId)
				}
			}, 10)
		})
	})

	// Cleanup recording state when window is closed
	chrome.windows.onRemoved.addListener((windowId) => {
		webRecorderWindows.delete(windowId)
		for (const [port, wId] of sidepanelConnections) {
			if (wId === windowId) sidepanelConnections.delete(port)
		}
		if (sidepanelConnections.size === 0) sidepanelConnected = false
	})

	// ── Tab event listeners for seamless tab-switch recording ──

	// When user switches to a different tab, transfer recording state
	chrome.tabs.onActivated.addListener(async (activeInfo) => {
		const tab = await chrome.tabs.get(activeInfo.tabId)
		const windowId = tab.windowId
		const state = webRecorderWindows.get(windowId)

		if (
			sidepanelConnected &&
			state &&
			state.isRecording &&
			activeInfo.tabId !== state.currentTabId
		) {
			console.log('[WebRecorder] Tab switched:', state.currentTabId, '→', activeInfo.tabId)

			// Stop recording on old tab
			if (state.currentTabId) {
				chrome.tabs.sendMessage(state.currentTabId, { action: 'stopRecording' }).catch(() => {})
			}

			// Start recording on new tab (inject scripts if needed)
			if (tab.status === 'complete') {
				try {
					await chrome.scripting
						.executeScript({
							target: { tabId: activeInfo.tabId, allFrames: false },
							files: ['webrecorder/bundles/zip-utils.min.js', 'webrecorder/bundles/content.min.js'],
						})
						.catch(() => {})
					chrome.tabs.sendMessage(activeInfo.tabId, { action: 'startRecording' }).catch(() => {})
				} catch {
					// Tab may be restricted or unavailable
				}
			}

			state.currentTabId = activeInfo.tabId
		}
	})

	// When the recorded page reloads/navigates, re-activate content script recording
	chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
		const state = webRecorderWindows.get(tab.windowId)

		if (
			sidepanelConnected &&
			state &&
			state.isRecording &&
			tabId === state.currentTabId &&
			changeInfo.status === 'complete'
		) {
			console.log('[WebRecorder] Page reloaded on tab', tabId, '— re-activating recording')
			chrome.tabs.sendMessage(tabId, { action: 'startRecording' }).catch(() => {})
		}
	})

	// message proxy

	chrome.runtime.onMessage.addListener((message, sender, sendResponse): true | undefined => {
		// WebRecorder messages (action-based, not type-based)
		if (message.action !== undefined && message.type === undefined) {
			// Track whether sendResponse was called synchronously inside handleWebRecorderMessage.
			// Chrome requires: sync sendResponse → return false/undefined; async → return true.
			let responded = false
			const trackedSend: typeof sendResponse = (resp) => {
				responded = true
				sendResponse(resp)
			}
			handleWebRecorderMessage(message, sender, trackedSend)
			// If sendResponse was NOT called synchronously (async handler with await),
			// return true to keep the message channel open.
			return responded ? undefined : true
		}

		if (message.type === 'TAB_CONTROL') {
			return handleTabControlMessage(message, sender, sendResponse)
		} else if (message.type === 'PAGE_CONTROL') {
			return handlePageControlMessage(message, sender, sendResponse)
		} else if (message.type === 'SINGLEFILE_SAVE') {
			savePageAsHTML(message.tabId).then(sendResponse)
			return true
		} else {
			sendResponse({ error: 'Unknown message type' })
			return
		}
	})

	// external messages (from localhost launcher page via externally_connectable)

	chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
		if (message.type === 'OPEN_HUB') {
			openOrFocusHubTab(message.wsPort).then(() => {
				if (sender.tab?.id) chrome.tabs.remove(sender.tab.id)
				sendResponse({ ok: true })
			})
			return true
		}
	})

	// setup

	chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})
})

async function openOrFocusHubTab(wsPort: number) {
	const hubUrl = chrome.runtime.getURL('hub.html')
	const existing = await chrome.tabs.query({ url: `${hubUrl}*` })

	if (existing.length > 0 && existing[0].id) {
		await chrome.tabs.update(existing[0].id, {
			active: true,
			url: `${hubUrl}?ws=${wsPort}`,
		})
		return
	}

	await chrome.tabs.create({ url: `${hubUrl}?ws=${wsPort}`, pinned: true })
}
