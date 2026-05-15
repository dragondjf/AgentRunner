/**
 * background logics for RemotePageController
 * - redirect messages from RemotePageController(Agent, extension pages) to ContentScript
 */

export function handlePageControlMessage(
	message: { type: 'PAGE_CONTROL'; action: string; payload: any; targetTabId: number },
	sender: chrome.runtime.MessageSender,
	sendResponse: (response: unknown) => void
): true | undefined {
	const PREFIX = '[RemotePageController.background]'

	const debug = console.debug.bind(console, `\x1b[90m${PREFIX}\x1b[0m`)

	const { action, payload, targetTabId } = message

	if (action === 'get_my_tab_id') {
		debug('get_my_tab_id', sender.tab?.id)
		sendResponse({ tabId: sender.tab?.id || null })
		return
	}

	// ping action: check if content script is alive on target tab
	if (action === 'ping_content_script') {
		chrome.tabs
			.sendMessage(targetTabId, { type: 'PAGE_CONTROL', action: 'ping', payload })
			.then((result) => sendResponse({ alive: true, result }))
			.catch((error) => {
				console.warn(PREFIX, `Content script not responding on tab ${targetTabId}:`, error.message)
				sendResponse({
					alive: false,
					error: error instanceof Error ? error.message : String(error),
				})
			})
		return true // async response
	}

	// proxy to content script
	chrome.tabs
		.sendMessage(targetTabId, {
			type: 'PAGE_CONTROL',
			action,
			payload,
		})
		.then((result) => {
			sendResponse(result)
		})
		.catch((error) => {
			console.error(PREFIX, `Failed to forward "${action}" to tab ${targetTabId}:`, error.message)
			sendResponse({
				success: false,
				error: `Content script not found on this page. (${error instanceof Error ? error.message : String(error)}) Please refresh the page or re-open the tab.`,
			})
		})

	return true // async response
}
