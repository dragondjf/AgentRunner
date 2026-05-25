/**
 * SingleFile bridge — handles internal SingleFile messages from content scripts
 * that are normally handled by SingleFile's own background service worker.
 *
 * These messages are critical for the save pipeline:
 *   - lazyTimeout.setTimeout/clearTimeout  →  timer-based deferred loading
 *   - frameTree.ackInitRequest/initResponse →  frame tree coordination
 *   - fetch/fetchFrame                      →  CORS-free network requests via background
 *
 * SingleFile is licensed under AGPL-3.0-or-later.
 * Copyright 2010-2020 Gildas Lormeau
 */

// ── Lazy Timeout (timer management for deferred image loading) ──

interface TimeoutEntry {
	timerId: ReturnType<typeof setTimeout>
	tabId: number
	frameId?: number
}

// tabId → { type → TimeoutEntry }
const lazyTimeouts = new Map<number, Map<string, TimeoutEntry>>()

function handleLazySetTimeout(
	message: { type: string; delay: number },
	sender: chrome.runtime.MessageSender
): void {
	const tabId = sender.tab?.id
	if (!tabId) return

	const frameId = sender.frameId
	console.log(
		`[SingleFile:bridge] lazyTimeout.setTimeout type="${message.type}" delay=${message.delay} tabId=${tabId} frameId=${frameId}`
	)

	// Clear existing timeout of same type for this tab
	clearLazyTimeout(tabId, message.type)

	// Create new timeout
	const timerId = setTimeout(() => {
		console.log(`[SingleFile:bridge] lazyTimeout.onTimeout type="${message.type}" tabId=${tabId}`)
		// Fire-and-forget: notify content script that timeout fired
		chrome.tabs
			.sendMessage(
				tabId,
				{
					method: 'singlefile.lazyTimeout.onTimeout',
					type: message.type,
				},
				{ frameId }
			)
			.catch(() => {
				// Tab may have closed
			})
		// Clean up after firing
		cleanupTabTimeout(tabId, message.type)
	}, message.delay)

	let tabMap = lazyTimeouts.get(tabId)
	if (!tabMap) {
		tabMap = new Map()
		lazyTimeouts.set(tabId, tabMap)
	}
	tabMap.set(message.type, { timerId, tabId, frameId })
}

function handleLazyClearTimeout(
	message: { type: string },
	sender: chrome.runtime.MessageSender
): void {
	const tabId = sender.tab?.id
	if (!tabId) return

	console.log(`[SingleFile:bridge] lazyTimeout.clearTimeout type="${message.type}" tabId=${tabId}`)
	clearLazyTimeout(tabId, message.type)
}

function clearLazyTimeout(tabId: number, type: string): void {
	const tabMap = lazyTimeouts.get(tabId)
	if (tabMap) {
		const entry = tabMap.get(type)
		if (entry) {
			clearTimeout(entry.timerId)
			tabMap.delete(type)
		}
	}
}

function cleanupTabTimeout(tabId: number, type: string): void {
	const tabMap = lazyTimeouts.get(tabId)
	if (tabMap) {
		tabMap.delete(type)
		if (tabMap.size === 0) {
			lazyTimeouts.delete(tabId)
		}
	}
}

function cleanupAllTabTimeouts(tabId: number): void {
	const tabMap = lazyTimeouts.get(tabId)
	if (tabMap) {
		for (const entry of tabMap.values()) {
			clearTimeout(entry.timerId)
		}
		lazyTimeouts.delete(tabId)
	}
}

// ── Frame Tree (coordinates frame processing across iframes) ──

function handleFrameTreeMessage(message: any, sender: chrome.runtime.MessageSender): void {
	const method = message.method
	const tabId = sender.tab?.id
	if (!tabId) return

	console.log(
		`[SingleFile:bridge] frameTree message method="${method}" tabId=${tabId} frameId=${sender.frameId}`
	)

	// Forward to top frame (frameId: 0) — this is what SingleFile background does
	chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).catch((err) => {
		// Top frame may not have the handler yet — non-fatal
		console.warn(`[SingleFile:bridge] frameTree forward failed method="${method}":`, err.message)
	})
}

// ── Fetch (CORS-free network requests via background) ──

const MAX_CONTENT_SIZE = 8 * 1024 * 1024 // 8MB chunk size

async function handleFetch(
	message: { url: string; requestId: number; referrer?: string; headers?: Record<string, string> },
	sender: chrome.runtime.MessageSender
): Promise<void> {
	const tabId = sender.tab?.id
	if (!tabId) return

	console.log(
		`[SingleFile:bridge] fetch url="${message.url.substring(0, 100)}" requestId=${message.requestId} tabId=${tabId}`
	)

	try {
		const fetchHeaders: Record<string, string> = { ...message.headers }
		if (message.referrer) {
			fetchHeaders.Referer = message.referrer
		}

		const response = await fetch(message.url, { headers: fetchHeaders })
		const arrayBuffer = await response.arrayBuffer()
		const bytes = new Uint8Array(arrayBuffer)

		const responseHeaders: Record<string, string> = {}
		response.headers.forEach((value, key) => {
			responseHeaders[key] = value
		})

		// Send response in chunks if needed
		if (bytes.length <= MAX_CONTENT_SIZE) {
			await chrome.tabs.sendMessage(tabId, {
				method: 'singlefile.fetchResponse',
				requestId: message.requestId,
				headers: responseHeaders,
				status: response.status,
				truncated: false,
				finished: true,
				array: Array.from(bytes),
			})
		} else {
			// Chunked response
			for (let offset = 0; offset < bytes.length; offset += MAX_CONTENT_SIZE) {
				const chunk = bytes.slice(offset, offset + MAX_CONTENT_SIZE)
				const finished = offset + MAX_CONTENT_SIZE >= bytes.length
				await chrome.tabs.sendMessage(tabId, {
					method: 'singlefile.fetchResponse',
					requestId: message.requestId,
					headers: responseHeaders,
					status: response.status,
					truncated: true,
					finished,
					array: Array.from(chunk),
				})
			}
		}
		console.log(
			`[SingleFile:bridge] fetch done requestId=${message.requestId} size=${bytes.length} chunks=${Math.ceil(bytes.length / MAX_CONTENT_SIZE)}`
		)
	} catch (err) {
		const errMsg = err instanceof Error ? err.message : String(err)
		console.warn(`[SingleFile:bridge] fetch failed url="${message.url.substring(0, 100)}":`, errMsg)
		// Send error response so content script can continue
		try {
			await chrome.tabs.sendMessage(tabId, {
				method: 'singlefile.fetchResponse',
				requestId: message.requestId,
				error: errMsg,
				status: 0,
			})
		} catch {
			// Tab may have closed
		}
	}
}

// ── Main bridge message handler ──

/**
 * Initialize the SingleFile bridge — handles all singlefile.* internal messages.
 * Returns a cleanup function.
 */
export function initSingleFileBridge(): () => void {
	const handler = (
		message: any,
		sender: chrome.runtime.MessageSender
	): boolean | undefined | Promise<any> => {
		const method = message?.method
		if (!method || !method.startsWith('singlefile.')) {
			return // Not a singlefile message
		}

		const tabId = sender.tab?.id
		if (!tabId) return

		// Lazy timeout
		if (method === 'singlefile.lazyTimeout.setTimeout') {
			handleLazySetTimeout(message, sender)
			return true // Need to return true for async (though we use setTimeout, Promise.resolve is faster)
		}

		if (method === 'singlefile.lazyTimeout.clearTimeout') {
			handleLazyClearTimeout(message, sender)
			return
		}

		// Frame tree coordination — forward to top frame
		if (
			method === 'singlefile.frameTree.ackInitRequest' ||
			method === 'singlefile.frameTree.initResponse'
		) {
			handleFrameTreeMessage(message, sender)
			return
		}

		// Fetch — CORS-free proxy
		if (method === 'singlefile.fetch') {
			// Must return true to keep channel open for async response
			handleFetch(message, sender)
			return true
		}

		// fetchFrame is handled by forwarding the message to the correct frame
		if (method === 'singlefile.fetchFrame') {
			console.log(
				`[SingleFile:bridge] fetchFrame url="${message.url?.substring(0, 100)}" tabId=${tabId}`
			)
			// The frame-side content-fetch.js handles this
			return
		}

		console.log(`[SingleFile:bridge] 未处理的 singlefile 消息 method="${method}"`)
	}

	chrome.runtime.onMessage.addListener(handler)
	console.log('[SingleFile:bridge] Bridge initialized')

	// Clean up lazy timeouts on tab removal
	const tabRemovedListener = (tabId: number) => {
		cleanupAllTabTimeouts(tabId)
	}
	chrome.tabs.onRemoved.addListener(tabRemovedListener)

	return () => {
		chrome.runtime.onMessage.removeListener(handler)
		chrome.tabs.onRemoved.removeListener(tabRemovedListener)
	}
}
