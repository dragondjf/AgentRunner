/**
 * SingleFile script injector for PageAgent Extension.
 * Uses chrome.scripting.executeScript to dynamically inject SingleFile
 * content scripts into pages, avoiding conflicts with PageAgent's own content scripts.
 *
 * SingleFile is licensed under AGPL-3.0-or-later.
 * Copyright 2010-2020 Gildas Lormeau
 */
import { SINGLEFILE_SCRIPTS } from './types'

const injectedTabs = new Set<number>()

/**
 * Check if the chrome.scripting API is available.
 * Returns a user-friendly error message if not, or null if available.
 */
function ensureScriptingAPI(): string | null {
	if (!chrome?.scripting?.executeScript) {
		return 'chrome.scripting API 不可用。请重新加载扩展（chrome://extensions → 刷新），确保 "scripting" 权限已生效。'
	}
	return null
}

/**
 * Check if SingleFile scripts are already injected in a tab.
 */
export async function isSingleFileInjected(tabId: number): Promise<boolean> {
	const apiError = ensureScriptingAPI()
	if (apiError) {
		return injectedTabs.has(tabId)
	}
	try {
		const results = await chrome.scripting.executeScript({
			target: { tabId },
			func: () => !!(window as any).singlefile,
		})
		const injected = results[0]?.result === true
		if (injected) {
			injectedTabs.add(tabId)
		}
		return injected
	} catch {
		return injectedTabs.has(tabId)
	}
}

/**
 * Inject SingleFile scripts into a tab.
 * Follows SingleFile-MV3 injection order:
 * 1. Frame scripts (all_frames, ISOLATED world)
 * 2. Bootstrap scripts (main frame, ISOLATED world)
 * 3. Hook scripts (all_frames, MAIN world)
 * 4. Content scripts (main frame, ISOLATED world) — only if already bootstrapped
 *
 * Returns true if scripts were freshly injected, false if already present.
 */
export async function injectSingleFileScripts(tabId: number): Promise<boolean> {
	const apiError = ensureScriptingAPI()
	if (apiError) {
		throw new Error(apiError)
	}

	console.log(`[SingleFile:inject] tabId=${tabId} 开始检查是否已注入...`)
	const alreadyInjected = await isSingleFileInjected(tabId)
	console.log(`[SingleFile:inject] alreadyInjected=${alreadyInjected}`)

	if (!alreadyInjected) {
		// Phase 1: Inject frame scripts in all frames (ISOLATED world)
		console.log(`[SingleFile:inject] Phase1: 注入 frame scripts (all_frames)...`)
		try {
			await chrome.scripting.executeScript({
				target: { tabId, allFrames: true },
				files: SINGLEFILE_SCRIPTS.FRAME_SCRIPTS as unknown as string[],
			})
			console.log(`[SingleFile:inject] Phase1: 成功`)
		} catch (err) {
			console.warn(`[SingleFile:inject] Phase1: 部分失败 (non-fatal):`, err)
		}

		// Phase 2: Inject bootstrap scripts in main frame (ISOLATED world)
		console.log(`[SingleFile:inject] Phase2: 注入 bootstrap scripts...`)
		try {
			await chrome.scripting.executeScript({
				target: { tabId },
				files: SINGLEFILE_SCRIPTS.BOOTSTRAP_SCRIPTS as unknown as string[],
			})
			console.log(`[SingleFile:inject] Phase2: 成功`)
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err)
			console.error(`[SingleFile:inject] Phase2: 失败`, msg)
			throw new Error(`Bootstrap script injection failed: ${msg}`, { cause: err })
		}

		// Phase 3: Inject hook scripts in all frames (MAIN world)
		console.log(`[SingleFile:inject] Phase3: 注入 hook scripts (MAIN world)...`)
		try {
			await chrome.scripting.executeScript({
				target: { tabId, allFrames: true },
				files: SINGLEFILE_SCRIPTS.HOOK_SCRIPTS as unknown as string[],
				world: 'MAIN',
			})
			console.log(`[SingleFile:inject] Phase3: 成功`)
		} catch (err) {
			console.warn(`[SingleFile:inject] Phase3: 部分失败 (non-fatal):`, err)
		}

		// Verify injection succeeded
		console.log(`[SingleFile:inject] 验证注入结果...`)
		const verified = await isSingleFileInjected(tabId)
		console.log(`[SingleFile:inject] verified=${verified}`)
		if (!verified) {
			throw new Error(
				'SingleFile injection failed. The page may be restricted (chrome://, edge://, etc.) or the scripts could not be loaded.'
			)
		}
	}

	// Phase 4: Inject content scripts (always, as they activate SingleFile on the page)
	console.log(`[SingleFile:inject] Phase4: 注入 content scripts...`)
	try {
		await chrome.scripting.executeScript({
			target: { tabId },
			files: SINGLEFILE_SCRIPTS.CONTENT_SCRIPTS as unknown as string[],
		})
		console.log(`[SingleFile:inject] Phase4: 成功`)
	} catch (err) {
		const msg = err instanceof Error ? err.message : String(err)
		console.error(`[SingleFile:inject] Phase4: 失败`, msg)
		throw new Error(`Content script injection failed: ${msg}`, { cause: err })
	}

	injectedTabs.add(tabId)
	console.log(`[SingleFile:inject] 全部完成, tabId=${tabId} marked as injected`)
	return !alreadyInjected
}

/**
 * Cancel a save operation in progress on a tab.
 */
export async function cancelSaveOperation(
	tabId: number,
	options?: { loadDeferredImages?: boolean; loadDeferredImagesKeepZoomLevel?: boolean }
): Promise<void> {
	try {
		await chrome.tabs.sendMessage(tabId, {
			method: 'content.cancelSave',
			options: {
				loadDeferredImages: options?.loadDeferredImages ?? false,
				loadDeferredImagesKeepZoomLevel: options?.loadDeferredImagesKeepZoomLevel ?? false,
			},
		})
	} catch {
		// Tab may have been closed or content script not available — non-fatal
	}
}

/**
 * Clear the injection tracking for a tab (e.g. when tab is closed).
 */
export function clearInjectionState(tabId: number): void {
	injectedTabs.delete(tabId)
}
