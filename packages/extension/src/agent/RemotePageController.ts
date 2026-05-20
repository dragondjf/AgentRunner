import type { BrowserState } from '@page-agent/page-controller'

import type { TabsController } from './TabsController'

const PREFIX = '[RemotePageController]'

const debug = console.debug.bind(console, `\x1b[90m${PREFIX}\x1b[0m`)

function sendMessage(message: {
	type: 'PAGE_CONTROL'
	action: string
	targetTabId: number
	payload?: any
}): Promise<any> {
	return chrome.runtime.sendMessage(message).catch((error) => {
		console.error(PREFIX, message.action, error)
		return null
	})
}

/** Error message pattern indicating content script is not connected */
const CONTENT_SCRIPT_NOT_FOUND_PATTERNS = [
	'Receiving end does not exist',
	'Could not establish connection',
	'The message port closed before a response was received',
]

function isContentScriptNotFoundError(errorMsg: string): boolean {
	return CONTENT_SCRIPT_NOT_FOUND_PATTERNS.some((p) => errorMsg.includes(p))
}

/**
 * Agent side page controller.
 * - live in the agent env (extension page or content script)
 * - communicates with remote PageController via sw
 */
export class RemotePageController {
	tabsController: TabsController

	constructor(tabsController: TabsController) {
		this.tabsController = tabsController
	}

	get currentTabId(): number | null {
		return this.tabsController.currentTabId
	}

	private async getCurrentUrl(): Promise<string> {
		if (!this.currentTabId) return ''
		const { url } = await this.tabsController.getTabInfo(this.currentTabId)
		return url || ''
	}

	private async getCurrentTitle(): Promise<string> {
		if (!this.currentTabId) return ''
		const { title } = await this.tabsController.getTabInfo(this.currentTabId)
		return title || ''
	}

	/**
	 * Check if the content script is alive on the current tab.
	 * Returns true if content script responds, false otherwise.
	 */
	async checkContentScriptAlive(): Promise<{ alive: boolean; error?: string }> {
		if (!this.currentTabId) return { alive: false, error: 'No tab selected' }

		const result = await sendMessage({
			type: 'PAGE_CONTROL',
			action: 'ping_content_script',
			targetTabId: this.currentTabId,
		})

		if (!result) return { alive: false, error: 'No response from background service worker' }

		if (result.alive) return { alive: true }

		return { alive: false, error: result.error || 'Content script not responding' }
	}

	/**
	 * Ensure content script is available. If not, returns a user-friendly error message.
	 * Call this before starting agent execution to fail fast with a clear message.
	 */
	async ensureContentScript(): Promise<string | null> {
		const { alive, error } = await this.checkContentScriptAlive()
		if (alive) return null

		const url = await this.getCurrentUrl()
		return (
			`⚠️ Cannot connect to page "${url}".\n` +
			`Reason: ${error}\n\n` +
			`Please try one of these:\n` +
			`  1. Refresh the target webpage (F5)\n` +
			`  2. Re-open the target tab\n` +
			`  3. Go to chrome://extensions and click reload button on Page Agent extension\n` +
			`\nThe extension's content script must be injected into the page for automation to work.`
		)
	}

	async getLastUpdateTime(): Promise<number> {
		if (!this.currentTabId) throw new Error('tabsController not initialized.')
		return sendMessage({
			type: 'PAGE_CONTROL',
			action: 'get_last_update_time',
			targetTabId: this.currentTabId,
		})
	}

	async getBrowserState(): Promise<BrowserState> {
		let browserState: BrowserState
		debug('getBrowserState', this.currentTabId)

		const currentUrl = await this.getCurrentUrl()
		const currentTitle = await this.getCurrentTitle()

		if (!this.currentTabId || !isContentScriptAllowed(currentUrl)) {
			browserState = {
				url: currentUrl,
				title: currentTitle,
				header: '',
				content: '(empty page. either current page is not readable or not loaded yet.)',
				footer: '',
			}
		} else {
			const rawResult = await sendMessage({
				type: 'PAGE_CONTROL',
				action: 'get_browser_state',
				targetTabId: this.currentTabId,
			})

			// Defense: if content script is not connected, return a clear error state instead of broken data
			if (!rawResult || rawResult.success === false || typeof rawResult.content !== 'string') {
				const errMsg =
					rawResult?.error && isContentScriptNotFoundError(rawResult.error)
						? `CONTENT_SCRIPT_DISCONNECTED:${rawResult.error}`
						: rawResult?.error || 'Invalid browser state response'
				console.warn(PREFIX, `getBrowserState failed: ${errMsg}`)

				browserState = {
					url: currentUrl,
					title: currentTitle,
					header: '',
					content: `⚠️ Cannot read page content. The extension's content script is not running on this page.\n\nError: ${errMsg}\n\nPlease refresh the page (F5) to re-inject the content script, then retry.`,
					footer: '',
				}
			} else {
				browserState = rawResult as BrowserState
			}
		}

		const sum = await this.tabsController.summarizeTabs()
		browserState.header = sum + '\n\n' + (browserState.header || '')

		debug('getBrowserState: success', this.currentTabId, browserState)

		return browserState
	}

	async updateTree(): Promise<void> {
		if (!this.currentTabId || !isContentScriptAllowed(await this.getCurrentUrl())) {
			return
		}

		await sendMessage({
			type: 'PAGE_CONTROL',
			action: 'update_tree',
			targetTabId: this.currentTabId,
		})
	}

	async cleanUpHighlights(): Promise<void> {
		if (!this.currentTabId || !isContentScriptAllowed(await this.getCurrentUrl())) {
			return
		}

		await sendMessage({
			type: 'PAGE_CONTROL',
			action: 'clean_up_highlights',
			targetTabId: this.currentTabId,
		})
	}

	async clickElement(...args: any[]): Promise<DomActionReturn> {
		const res = await this.remoteCallDomAction('click_element', args)
		// @note may cause page navigation, wait for 1 second to ensure the page loading started
		await new Promise((resolve) => setTimeout(resolve, 1000))
		return res
	}

	async inputText(...args: any[]): Promise<DomActionReturn> {
		return this.remoteCallDomAction('input_text', args)
	}

	async selectOption(...args: any[]): Promise<DomActionReturn> {
		return this.remoteCallDomAction('select_option', args)
	}

	async scroll(...args: any[]): Promise<DomActionReturn> {
		return this.remoteCallDomAction('scroll', args)
	}

	async scrollHorizontally(...args: any[]): Promise<DomActionReturn> {
		return this.remoteCallDomAction('scroll_horizontally', args)
	}

	async executeJavascript(...args: any[]): Promise<DomActionReturn> {
		return this.remoteCallDomAction('execute_javascript', args)
	}

	async extractTable(...args: any[]): Promise<DomActionReturn> {
		return this.remoteCallDomAction('extract_table', args)
	}

	/**
	 * Smart Probe: Pick an element from the page and extract its content as Markdown.
	 * Returns structured result with element info and formatted content.
	 */
	async probeElement(options?: {
		maxDepth?: number
		includeHidden?: boolean
		maxTextLength?: number
		format?: 'markdown' | 'json' | 'html'
	}): Promise<DomActionReturn> {
		return this.remoteCallDomAction('probe_element', [options])
	}

	/** @note Managed by content script via storage polling. */
	async showMask(): Promise<void> {}
	/** @note Managed by content script via storage polling. */
	async hideMask(): Promise<void> {}
	/** @note Managed by content script via storage polling. */
	dispose(): void {}

	private async remoteCallDomAction(action: string, payload: any[]): Promise<DomActionReturn> {
		if (!this.currentTabId) {
			return { success: false, message: 'RemotePageController not initialized.' }
		}

		if (!isContentScriptAllowed(await this.getCurrentUrl())) {
			return {
				success: false,
				message:
					'Operation not allowed on this page. Use open_new_tab to navigate to a web page first.',
			}
		}

		const result = await sendMessage({
			type: 'PAGE_CONTROL',
			action: action,
			targetTabId: this.currentTabId!,
			payload,
		})

		// Normalize error responses into consistent DomActionReturn format
		if (!result) {
			return {
				success: false,
				message: `❌ No response from page for action "${action}". The content script may not be running.`,
			}
		}

		if (result.success === false) {
			const errorMsg = result.error || 'Unknown error'
			if (isContentScriptNotFoundError(errorMsg)) {
				return {
					success: false,
					message: `❌ Content script not responding. Please refresh the page (F5) and try again. (${errorMsg})`,
				}
			}
			return {
				success: false,
				message: `❌ ${errorMsg}`,
			}
		}

		return result as DomActionReturn
	}
}

interface DomActionReturn {
	success: boolean
	message: string
}

/**
 * Check if a URL can run content scripts.
 */
export function isContentScriptAllowed(url: string | undefined): boolean {
	if (!url) return false

	const restrictedPatterns = [
		/^chrome:\/\//,
		/^chrome-extension:\/\//,
		/^about:/,
		/^edge:\/\//,
		/^brave:\/\//,
		/^opera:\/\//,
		/^vivaldi:\/\//,
		/^file:\/\//,
		/^view-source:/,
		/^devtools:\/\//,
	]

	return !restrictedPatterns.some((pattern) => pattern.test(url))
}
