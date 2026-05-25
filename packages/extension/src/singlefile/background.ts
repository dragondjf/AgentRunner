/**
 * SingleFile background handler for PageAgent Extension.
 *
 * Coordinates the save workflow:
 * 1. Inject scripts via chrome.scripting.executeScript
 * 2. Send content.save message to the content script
 * 3. Handle the download response via chrome.downloads API
 *
 * SingleFile is licensed under AGPL-3.0-or-later.
 * Copyright 2010-2020 Gildas Lormeau
 */
import { cancelSaveOperation, clearInjectionState, injectSingleFileScripts } from './injector'
import { DEFAULT_SAVE_OPTIONS, type SingleFileResult, type SingleFileSaveOptions } from './types'

// ── Active save tracking ──

interface ActiveSave {
	tabId: number
	url: string
	status: 'injecting' | 'saving' | 'downloading'
	cancelled: boolean
	resolve: (result: SingleFileResult) => void
	reject: (error: Error) => void
}

const activeSaves = new Map<number, ActiveSave>()

/** Timeout for the entire save operation (ms) */
const SAVE_TIMEOUT_MS = 120_000

// ── Message types for internal routing ──

interface SingleFileProgressMessage {
	type: 'SINGLEFILE_PROGRESS'
	stage: string
	message?: string
}

interface SingleFileCompleteMessage {
	type: 'SINGLEFILE_COMPLETE'
	success: boolean
	filename?: string
	error?: string
}

// ── Download tracking ──

const downloadToSave = new Map<number, ActiveSave>()

function setupDownloadListener(): void {
	if (chrome.downloads?.onChanged) {
		chrome.downloads.onChanged.addListener((delta) => {
			if (delta.state?.current === 'complete') {
				const save = downloadToSave.get(delta.id)
				if (save && !save.cancelled) {
					downloadToSave.delete(delta.id)
					chrome.downloads.search({ id: delta.id }).then((items) => {
						const item = items[0]
						save.resolve({ success: true, filename: item?.filename })
						activeSaves.delete(save.tabId)
					})
				}
			}
			if (delta.state?.current === 'interrupted') {
				const save = downloadToSave.get(delta.id)
				if (save && !save.cancelled) {
					downloadToSave.delete(delta.id)
					if ((delta as any).error?.current === 'USER_CANCELED') {
						save.resolve({ success: false, error: 'User cancelled the download' })
					} else {
						save.reject(new Error('Download interrupted'))
					}
					activeSaves.delete(save.tabId)
				}
			}
		})
	}
}

let downloadListenerSetup = false

// ── Public API ──

/**
 * Save the current page of a tab as a single HTML file.
 * This is the main entry point — called from the sidepanel UI.
 *
 * @param tabId - The tab to save
 * @param options - Override default save options
 * @returns Promise that resolves with the result
 */
export async function savePageAsHTML(
	tabId: number,
	options: SingleFileSaveOptions = {}
): Promise<SingleFileResult> {
	// Validate chrome.scripting API availability
	if (!chrome?.scripting?.executeScript) {
		return {
			success: false,
			error: '缺少 "scripting" 权限。请在 chrome://extensions 中刷新扩展以激活新权限。',
		}
	}

	// Validate the tab
	const tab = await chrome.tabs.get(tabId).catch(() => null)
	if (!tab) {
		return { success: false, error: 'Tab not found' }
	}

	const url = tab.url || ''
	if (
		!url ||
		url.startsWith('chrome://') ||
		url.startsWith('chrome-extension://') ||
		url.startsWith('edge://')
	) {
		return { success: false, error: 'Cannot save restricted pages (chrome://, edge://, etc.)' }
	}

	// Check for existing save on this tab
	if (activeSaves.has(tabId)) {
		return { success: false, error: 'A save operation is already in progress on this tab' }
	}

	return new Promise<SingleFileResult>((resolve, reject) => {
		const save: ActiveSave = {
			tabId,
			url,
			status: 'injecting',
			cancelled: false,
			resolve,
			reject,
		}

		activeSaves.set(tabId, save)

		// Timeout guard
		const timeout = setTimeout(() => {
			if (activeSaves.has(tabId)) {
				activeSaves.delete(tabId)
				save.cancelled = true
				resolve({ success: false, error: 'Save operation timed out after 120 seconds' })
			}
		}, SAVE_TIMEOUT_MS)

		// Override resolve/reject to clear timeout
		const wrappedResolve = (result: SingleFileResult) => {
			clearTimeout(timeout)
			if (!save.cancelled) {
				resolve(result)
			}
		}
		const wrappedReject = (error: Error) => {
			clearTimeout(timeout)
			if (!save.cancelled) {
				reject(error)
			}
		}

		save.resolve = wrappedResolve
		save.reject = wrappedReject

		// Execute save flow
		performSave(save, options).catch(wrappedReject)
	})
}

/**
 * Cancel an active save on a tab.
 */
export async function cancelActiveSave(tabId: number): Promise<void> {
	const save = activeSaves.get(tabId)
	if (save) {
		save.cancelled = true
		activeSaves.delete(tabId)
		save.resolve({ success: false, error: 'Cancelled by user' })
		// Also try to cancel at content script level
		await cancelSaveOperation(tabId)
	}
}

/**
 * Get the status of a save operation on a tab.
 */
export function getSaveStatus(tabId: number): string | null {
	return activeSaves.get(tabId)?.status ?? null
}

// ── Internal save flow ──

async function performSave(save: ActiveSave, options: SingleFileSaveOptions): Promise<void> {
	const mergedOptions = { ...DEFAULT_SAVE_OPTIONS, ...options }
	console.log(`[SingleFile:save] performSave 开始 tabId=${save.tabId}`, mergedOptions)

	try {
		// Step 1: Inject scripts
		save.status = 'injecting'
		console.log(`[SingleFile:save] Step1: 注入脚本...`)
		broadcastProgress(save, 'injecting', 'Injecting SingleFile scripts...')

		await injectSingleFileScripts(save.tabId)
		console.log(`[SingleFile:save] Step1: 注入完成`)

		if (save.cancelled) {
			console.warn(`[SingleFile:save] 已取消，退出`)
			return
		}

		// Step 2: Trigger save in content script
		save.status = 'saving'
		console.log(`[SingleFile:save] Step2: 发送 content.save...`)
		broadcastProgress(save, 'saving', 'Capturing page content...')

		const message = {
			method: 'content.save',
			options: {
				...mergedOptions,
				taskId: save.tabId, // Use tabId as taskId for tracking
				confirmFilename: false,
				filenameConflictAction: 'uniquify',
				backgroundSave: true,
			},
		}
		console.log(
			`[SingleFile:save] 发给 content script 的消息:`,
			JSON.stringify(message).slice(0, 500)
		)

		// Setup download listener if not already
		if (!downloadListenerSetup) {
			setupDownloadListener()
			downloadListenerSetup = true
		}

		// Send the save message — content script will respond with download data
		// The response comes back via chrome.runtime.sendMessage to the background
		// with method "downloads.download" which we intercept in our message listener
		try {
			const response = await chrome.tabs.sendMessage(save.tabId, message)
			console.log(`[SingleFile:save] content.save 返回:`, response)
		} catch (err) {
			const errMsg = err instanceof Error ? err.message : String(err)
			console.error(`[SingleFile:save] content.save 发送失败:`, errMsg)
			throw new Error(`Failed to send save command to page: ${errMsg}`, { cause: err })
		}

		// Note: The content script will send back a message that we'll handle
		// in the onMessage listener registered in initSingleFileListener()
		// The result will resolve via downloadToSave map or direct response

		save.status = 'downloading'
		console.log(`[SingleFile:save] 等待下载... (activeSaves.size=${activeSaves.size})`)
		broadcastProgress(save, 'downloading', 'Downloading saved HTML...')
	} catch (err) {
		const errMsg = err instanceof Error ? err.message : String(err)
		console.error(`[SingleFile:save] performSave 异常:`, errMsg)
		activeSaves.delete(save.tabId)
		save.reject(new Error(errMsg, { cause: err }))
	}
}

// ── Message listener for content script responses ──

/**
 * Initialize the SingleFile message listener.
 * Call this from background.ts in the defineBackground() function.
 * Returns a cleanup function.
 */
export function initSingleFileListener(): () => void {
	// Setup download listener for tracking completion
	if (!downloadListenerSetup) {
		setupDownloadListener()
		downloadListenerSetup = true
	}

	const listener = (
		message: any,
		sender: chrome.runtime.MessageSender
	): boolean | undefined | Promise<any> => {
		// Route SingleFile internal messages from content scripts
		// SingleFile content scripts send messages with { method: "downloads.download", ... }
		// to the background service worker for download handling
		const method = message?.method

		// Debug: log ALL messages with a "method" field from content scripts
		if (method && sender.tab) {
			console.log(`[SingleFile:listener] 收到消息 method="${method}" tabId=${sender.tab.id}`, {
				method,
				hasContent: !!message.content,
				hasURL: !!message.url,
				hasFilename: !!message.filename,
				contentLength: message.content?.length,
				taskId: message.taskId,
				keys: Object.keys(message),
			})
		}

		if (!method || typeof method !== 'string') {
			return
		}

		// Handle download message from content script
		if (method === 'downloads.download' || method === 'downloads.end') {
			console.log(`[SingleFile:listener] 处理 ${method} 消息...`)
			handleSingleFileDownload(message, sender).catch((err) => {
				console.error('[SingleFile] Download handling error:', err)
			})
			// Return true to indicate async response
			return true
		}

		// Log unhandled methods for debugging
		if (sender.tab) {
			console.log(
				`[SingleFile:listener] 未处理的消息 method="${method}", 当前 activeSaves 中有 ${activeSaves.size} 个任务`
			)
		}
	}

	chrome.runtime.onMessage.addListener(listener)
	console.log('[SingleFile] Message listener initialized (debug mode)')

	return () => {
		chrome.runtime.onMessage.removeListener(listener)
	}
}

/**
 * Handle a download message from the SingleFile content script.
 * This processes the HTML content and triggers a chrome.downloads.download.
 */
async function handleSingleFileDownload(
	message: any,
	sender: chrome.runtime.MessageSender
): Promise<void> {
	const tabId = sender.tab?.id
	console.log(
		`[SingleFile:download] handleSingleFileDownload method=${message.method} tabId=${tabId}`
	)
	if (!tabId) {
		console.warn('[SingleFile:download] No tabId in sender')
		return
	}

	// Handle save completion
	if (message.method === 'downloads.end') {
		console.log(`[SingleFile:download] downloads.end — taskId=${message.taskId}`)
		const save = activeSaves.get(tabId)
		if (save && !save.cancelled) {
			console.log(`[SingleFile:download] 标记保存完成 tabId=${tabId}`)
			activeSaves.delete(tabId)
			save.resolve({ success: true, filename: undefined })
		}
		businessOnSaveEnd(message.taskId)
		return
	}

	// Handle actual download
	if (!message.content && !message.url) {
		console.warn('[SingleFile:download] 没有 content 也没有 url — 跳过', {
			hasContent: !!message.content,
			hasURL: !!message.url,
			keys: Object.keys(message),
		})
		return
	}

	console.log(`[SingleFile:download] 准备下载`, {
		hasContent: !!message.content,
		contentLength: message.content?.length,
		hasURL: !!message.url,
		filename: message.filename,
		mimeType: message.mimeType,
	})

	try {
		let downloadUrl: string

		if (message.url) {
			// Content already provided via blob URL
			downloadUrl = message.url
			console.log(`[SingleFile:download] 使用 blob URL`)
		} else {
			// Create a data URL from the HTML content
			const mimeType = message.mimeType || 'text/html'
			const bytes = new TextEncoder().encode(message.content)
			const binary = Array.from(bytes, (b) => String.fromCharCode(b)).join('')
			const base64Content = btoa(binary)
			downloadUrl = `data:${mimeType};base64,${base64Content}`
			console.log(
				`[SingleFile:download] 生成 data: URL, 原始大小=${message.content.length}, base64大小=${base64Content.length}`
			)
		}

		const save = activeSaves.get(tabId)
		if (!save || save.cancelled) {
			console.warn(`[SingleFile:download] 找不到 activeSave 或已取消 tabId=${tabId}`)
			return
		}

		// Generate filename from URL, fallback to content script's filename
		const generatedName = urlToFilename(save.url)
		const safeFilename = ensureHtmlExtension(generatedName)
		console.log(`[SingleFile:download] 文件名: URL="${save.url}" -> "${safeFilename}"`)

		save.status = 'downloading'

		console.log(`[SingleFile:download] 调用 chrome.downloads.download... filename=${safeFilename}`)
		// Track download completion
		const downloadId = await chrome.downloads.download({
			url: downloadUrl,
			filename: safeFilename,
			saveAs: message.confirmFilename ?? false,
			conflictAction: message.filenameConflictAction ?? 'uniquify',
		})

		console.log(`[SingleFile:download] downloadId=${downloadId}, 注册到 downloadToSave`)
		downloadToSave.set(downloadId, save)
	} catch (err) {
		const errMsg = err instanceof Error ? err.message : String(err)
		console.error('[SingleFile] Download failed:', errMsg)
		const save = activeSaves.get(tabId)
		if (save && !save.cancelled) {
			activeSaves.delete(tabId)
			save.resolve({ success: false, error: `Download failed: ${errMsg}` })
		}
	}
}

/**
 * Handle save end callback (mirrors business.onSaveEnd).
 */
function businessOnSaveEnd(_taskId: number): void {
	// In the full SingleFile, this manages the task queue.
	// For our simplified integration, this is a no-op.
}

// ── Filename helpers ──

/**
 * Generate a human-readable filename from a page URL.
 * Example: https://github.com/gildas-lormeau/SingleFile-MV3
 *       → github.com_gildas-lormeau_SingleFile-MV3
 */
function urlToFilename(url: string): string {
	try {
		const u = new URL(url)
		let name = u.hostname
		const path = u.pathname.replace(/\/$/, '').replace(/^\//, '')
		if (path) {
			// Use hostname + path (sanitized)
			const pathSegments = path.split('/')
			// Take last 3 meaningful segments max
			const keySegments = pathSegments.filter((s) => s && s.length > 0).slice(-3)
			if (keySegments.length > 0) {
				name += '_' + keySegments.join('_')
			}
		}
		// Truncate to reasonable length
		if (name.length > 120) {
			name = name.substring(0, 120)
		}
		return name
	} catch {
		return 'page'
	}
}

/**
 * Ensure filename ends with .html extension.
 * Also sanitizes common invalid characters.
 */
function ensureHtmlExtension(filename: string): string {
	let safe = filename.trim() || 'page'

	// Replace invalid filename characters
	// eslint-disable-next-line no-control-regex
	safe = safe.replace(/[\\/:*?"<>|~\u0000-\u001F]/g, '_')

	// Normalize: replace whitespace-like unicode with spaces
	safe = safe.replace(/[\uFEFF\u200B-\u200F\u00A0]/g, ' ')

	// Trim trailing dots/spaces (Windows can't handle these)
	safe = safe.replace(/[.\s]+$/, '')

	// Add .html if missing
	if (!safe.endsWith('.html') && !safe.endsWith('.htm')) {
		safe += '.html'
	}

	return safe
}

// ── Progress broadcasting ──

function broadcastProgress(save: ActiveSave, _stage: string, message?: string): void {
	// Send a runtime message that the sidepanel can listen to
	const progressMsg: SingleFileProgressMessage = {
		type: 'SINGLEFILE_PROGRESS',
		stage: _stage,
		message,
	}
	chrome.runtime.sendMessage(progressMsg).catch(() => {
		// Sidepanel may not be open — non-fatal
	})
}

// ── Tab cleanup ──

/**
 * Clean up when a tab is closed.
 */
export function onTabRemoved(tabId: number): void {
	clearInjectionState(tabId)
	const save = activeSaves.get(tabId)
	if (save) {
		save.cancelled = true
		activeSaves.delete(tabId)
	}
}
