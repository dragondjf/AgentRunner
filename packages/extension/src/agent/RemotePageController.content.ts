/**
 * content script for RemotePageController
 */
import { PageController } from '@page-agent/page-controller'

/**
 * Check if an error indicates the extension context was invalidated.
 * This happens when the extension is reloaded while content script is still running on existing tabs.
 */
function isContextInvalidatedError(error: unknown): boolean {
	const msg = error instanceof Error ? error.message : String(error)
	return msg.includes('Extension context invalidated') || msg.includes('Extension context removed')
}

/**
 * Check if the extension runtime context is still alive.
 * chrome.runtime.id becomes undefined/null when the extension is reloaded.
 */
function isRuntimeAlive(): boolean {
	return !!(chrome.runtime && chrome.runtime.id)
}

/**
 * Safely access chrome.* APIs. Returns undefined if extension context is invalidated.
 * Handles both synchronous throws and async rejections from newer Chrome versions.
 */
function safeStorageGet(keys: string | string[]): Promise<Record<string, any> | undefined> {
	if (!isRuntimeAlive()) return Promise.resolve(undefined)

	try {
		return chrome.storage.local.get(keys).catch((error) => {
			if (isContextInvalidatedError(error)) return undefined
			throw error
		})
	} catch (error) {
		// Catch synchronous throws (Chrome may throw instead of rejecting in some versions)
		if (isContextInvalidatedError(error)) return Promise.resolve(undefined)
		return Promise.reject(error instanceof Error ? error : new Error(String(error)))
	}
}

export function initPageController() {
	// Bail early if extension context is already dead (stale content script after reload)
	if (!isRuntimeAlive()) return

	let pageController: PageController | null = null
	let intervalID: number | null = null

	const myTabIdPromise = (
		isRuntimeAlive()
			? chrome.runtime.sendMessage({ type: 'PAGE_CONTROL', action: 'get_my_tab_id' })
			: Promise.resolve(null)
	)
		.then((response) => {
			return (response as { tabId: number | null } | null)?.tabId ?? null
		})
		.catch((error) => {
			if (!isContextInvalidatedError(error)) {
				console.error('[RemotePageController.ContentScript]: Failed to get my tab id', error)
			}
			return null
		})

	function getPC(): PageController {
		if (!pageController) {
			pageController = new PageController({
				enableMask: false,
				viewportExpansion: 400,
			})
		}
		return pageController
	}

	intervalID = window.setInterval(async () => {
		const storage = await safeStorageGet(['agentHeartbeat', 'isAgentRunning', 'currentTabId'])

		// Extension was reloaded — context invalidated. Stop the interval to avoid flooding console.
		if (storage === undefined) {
			if (intervalID !== null) {
				window.clearInterval(intervalID)
				intervalID = null
			}
			if (pageController) {
				pageController.dispose()
				pageController = null
			}
			console.warn('[RemotePageController.ContentScript]: Extension context invalidated, stopping.')
			return
		}

		const agentHeartbeat: number | undefined = storage.agentHeartbeat
		const isAgentRunning: boolean | undefined = storage.isAgentRunning
		const currentTabId: number | undefined = storage.currentTabId

		const now = Date.now()
		const agentInTouch = typeof agentHeartbeat === 'number' && now - agentHeartbeat < 2_000

		const shouldShowMask = isAgentRunning && agentInTouch && currentTabId === (await myTabIdPromise)

		if (shouldShowMask) {
			const pc = getPC()
			pc.initMask()
			await pc.showMask()
		} else {
			// await getPC().hideMask()
			if (pageController) {
				pageController.hideMask()
				pageController.cleanUpHighlights()
			}
		}

		if (!isAgentRunning && agentInTouch) {
			if (pageController) {
				pageController.dispose()
				pageController = null
			}
		}
	}, 500)

	chrome.runtime.onMessage.addListener((message, sender, sendResponse): true | undefined => {
		if (message.type !== 'PAGE_CONTROL') {
			return
		}

		const { action, payload } = message
		const methodName = getMethodName(action)

		const pc = getPC() as any

		switch (action) {
			case 'get_last_update_time':
			case 'get_browser_state':
			case 'update_tree':
			case 'clean_up_highlights':
			case 'click_element':
			case 'input_text':
			case 'select_option':
			case 'scroll':
			case 'scroll_horizontally':
			case 'execute_javascript':
			case 'extract_table':
			case 'probe_element':
				pc[methodName](...(payload || []))
					.then((result: any) => {
						try {
							sendResponse(result)
						} catch (e) {
							if (!isContextInvalidatedError(e)) console.error('[Content] sendResponse failed:', e)
						}
					})
					.catch((error: any) => {
						try {
							sendResponse({
								success: false,
								error: error instanceof Error ? error.message : String(error),
							})
						} catch (e) {
							if (!isContextInvalidatedError(e)) console.error('[Content] sendResponse error:', e)
						}
					})
				break

			case 'ping':
				try {
					sendResponse({ pong: true, url: window.location.href })
				} catch (e) {
					if (!isContextInvalidatedError(e)) console.error('[Content] ping response failed:', e)
				}
				break

			default:
				try {
					sendResponse({
						success: false,
						error: `Unknown PAGE_CONTROL action: ${action}`,
					})
				} catch (e) {
					console.error('[Content] default response failed:', e)
				}
		}

		return true
	})
}

function getMethodName(action: string): string {
	switch (action) {
		case 'get_last_update_time':
			return 'getLastUpdateTime' as const
		case 'get_browser_state':
			return 'getBrowserState' as const
		case 'update_tree':
			return 'updateTree' as const
		case 'clean_up_highlights':
			return 'cleanUpHighlights' as const

		// DOM actions

		case 'click_element':
			return 'clickElement' as const
		case 'input_text':
			return 'inputText' as const
		case 'select_option':
			return 'selectOption' as const
		case 'scroll':
			return 'scroll' as const
		case 'scroll_horizontally':
			return 'scrollHorizontally' as const
		case 'execute_javascript':
			return 'executeJavascript' as const
		case 'extract_table':
			return 'extractTable' as const
		case 'probe_element':
			return 'probeElement' as const

		default:
			return action
	}
}
