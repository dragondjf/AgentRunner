/**
 * Copyright (C) 2025 Alibaba Group Holding Limited
 * All rights reserved.
 *
 * PageController - Manages DOM operations and element interactions.
 * Designed to be independent of LLM and can be tested in unit tests.
 * All public methods are async for potential remote calling support.
 */
import {
	clickElement,
	getElementByIndex,
	inputTextElement,
	scrollHorizontally,
	scrollVertically,
	selectOptionElement,
} from './actions'
import * as dom from './dom'
import type { FlatDomTree, InteractiveElementDomNode } from './dom/dom_tree/type'
import { getPageInfo } from './dom/getPageInfo'
import { patchReact } from './patches/react'
import { isAnchorElement } from './utils'

/**
 * Configuration for PageController
 */
export interface PageControllerConfig extends dom.DomConfig {
	/** Enable visual mask overlay during operations (default: false) */
	enableMask?: boolean
}

/**
 * Structured browser state for LLM consumption
 */
export interface BrowserState {
	url: string
	title: string
	/** Page info + scroll position hint (e.g. "Page info: 1920x1080px...\n[Start of page]") */
	header: string
	/** Simplified HTML of interactive elements */
	content: string
	/** Page footer hint (e.g. "... 300 pixels below ..." or "[End of page]") */
	footer: string
}

interface ActionResult {
	success: boolean
	message: string
}

/**
 * PageController manages DOM state and element interactions.
 * It provides async methods for all DOM operations, keeping state isolated.
 *
 * @lifecycle
 * - beforeUpdate: Emitted before the DOM tree is updated.
 * - afterUpdate: Emitted after the DOM tree is updated.
 */
export class PageController extends EventTarget {
	private config: PageControllerConfig

	/** Corresponds to eval_page in browser-use */
	private flatTree: FlatDomTree | null = null

	/**
	 * All highlighted index-mapped interactive elements
	 * Corresponds to DOMState.selector_map in browser-use
	 */
	private selectorMap = new Map<number, InteractiveElementDomNode>()

	/** Index -> element text description mapping */
	private elementTextMap = new Map<number, string>()

	/**
	 * Simplified HTML for LLM consumption.
	 * Corresponds to clickable_elements_to_string in browser-use
	 */
	private simplifiedHTML = '<EMPTY>'

	/** last time the tree was updated */
	private lastTimeUpdate = 0

	/** Whether the tree has been indexed at least once */
	private isIndexed = false

	/** Visual mask overlay for blocking user interaction during automation */
	private mask: InstanceType<typeof import('./mask/SimulatorMask').SimulatorMask> | null = null
	private maskReady: Promise<void> | null = null

	constructor(config: PageControllerConfig = {}) {
		super()

		this.config = config

		patchReact(this)

		if (config.enableMask) this.initMask()
	}

	/**
	 * Initialize mask asynchronously (dynamic import to avoid CSS loading in Node)
	 */
	initMask() {
		if (this.maskReady !== null) return
		this.maskReady = (async () => {
			const { SimulatorMask } = await import('./mask/SimulatorMask')
			this.mask = new SimulatorMask()
		})()
	}
	// ======= State Queries =======

	/**
	 * Get current page URL
	 */
	async getCurrentUrl(): Promise<string> {
		return window.location.href
	}

	/**
	 * Get last tree update timestamp
	 */
	async getLastUpdateTime(): Promise<number> {
		return this.lastTimeUpdate
	}

	/**
	 * Get structured browser state for LLM consumption.
	 * Automatically calls updateTree() to refresh the DOM state.
	 */
	async getBrowserState(): Promise<BrowserState> {
		const url = window.location.href
		const title = document.title
		const pi = getPageInfo()
		const viewportExpansion = dom.resolveViewportExpansion(this.config.viewportExpansion)

		await this.updateTree()

		const content = this.simplifiedHTML

		// Build table metadata info for agent awareness
		let tableInfo = ''
		const tables = document.querySelectorAll('table')
		if (tables.length > 0) {
			const tableDetails = Array.from(tables).map((t, i) => {
				const rows = t.querySelectorAll(':scope > tbody > tr, :scope > tr').length
				const headerCells = t.querySelectorAll('tr:first-child th, tr:first-child td')
				const cols = headerCells.length
				const captionEl = t.caption || t.querySelector('caption')
				const caption = captionEl?.textContent?.trim() || ''
				return `  [${i}] ${rows} rows × ${cols} cols${caption ? ` (${caption})` : ''}`
			})
			tableInfo = `\n\n📊 Tables detected: ${tables.length}\n${tableDetails.join('\n')}`
		}

		// Build header: page info + scroll position hint
		const titleLine = `Current Page: [${title}](${url})`

		const pageInfoLine = `Page info: ${pi.viewport_width}x${pi.viewport_height}px viewport, ${pi.page_width}x${pi.page_height}px total page size, ${pi.pages_above.toFixed(1)} pages above, ${pi.pages_below.toFixed(1)} pages below, ${pi.total_pages.toFixed(1)} total pages, at ${(pi.current_page_position * 100).toFixed(0)}% of page`

		const elementsLabel =
			viewportExpansion === -1
				? 'Interactive elements from top layer of the current page (full page):'
				: 'Interactive elements from top layer of the current page inside the viewport:'

		const hasContentAbove = pi.pixels_above > 4
		const scrollHintAbove =
			hasContentAbove && viewportExpansion !== -1
				? `... ${pi.pixels_above} pixels above (${pi.pages_above.toFixed(1)} pages) - scroll to see more ...`
				: '[Start of page]'

		const header = `${titleLine}\n${pageInfoLine}\n\n${elementsLabel}\n\n${scrollHintAbove}`

		// Build footer: scroll position hint
		const hasContentBelow = pi.pixels_below > 4
		const footer =
			hasContentBelow && viewportExpansion !== -1
				? `... ${pi.pixels_below} pixels below (${pi.pages_below.toFixed(1)} pages) - scroll to see more ...`
				: '[End of page]'

		return { url, title, header, content: content + tableInfo, footer }
	}

	// ======= DOM Tree Operations =======

	/**
	 * Update DOM tree, returns simplified HTML for LLM.
	 * This is the main method to refresh the page state.
	 * Automatically bypasses mask during DOM extraction if enabled.
	 */
	async updateTree(): Promise<string> {
		this.dispatchEvent(new Event('beforeUpdate'))

		this.lastTimeUpdate = Date.now()

		// Temporarily bypass mask to allow DOM extraction
		if (this.mask) {
			this.mask.wrapper.style.pointerEvents = 'none'
		}

		dom.cleanUpHighlights()

		const blacklist = [
			...(this.config.interactiveBlacklist || []),
			...Array.from(document.querySelectorAll('[data-page-agent-not-interactive]')),
		]

		this.flatTree = dom.getFlatTree({
			...this.config,
			interactiveBlacklist: blacklist,
		})

		this.simplifiedHTML = dom.flatTreeToString(
			this.flatTree,
			this.config.includeAttributes,
			this.config.keepSemanticTags
		)

		this.selectorMap.clear()
		this.selectorMap = dom.getSelectorMap(this.flatTree)

		this.elementTextMap.clear()
		this.elementTextMap = dom.getElementTextMap(this.simplifiedHTML)

		// Mark as indexed - now element actions are allowed
		this.isIndexed = true

		// Restore mask blocking
		if (this.mask) {
			this.mask.wrapper.style.pointerEvents = 'auto'
		}

		this.dispatchEvent(new Event('afterUpdate'))

		return this.simplifiedHTML
	}

	/**
	 * Clean up all element highlights
	 */
	async cleanUpHighlights(): Promise<void> {
		console.log('[PageController] cleanUpHighlights')
		dom.cleanUpHighlights()
	}

	// ======= Element Actions =======

	/**
	 * Ensure the tree has been indexed before any index-based operation.
	 * Throws if updateTree() hasn't been called yet.
	 */
	private assertIndexed(): void {
		if (!this.isIndexed) {
			throw new Error('DOM tree not indexed yet. Can not perform actions on elements.')
		}
	}

	/**
	 * Click element by index
	 */
	async clickElement(index: number): Promise<ActionResult> {
		try {
			this.assertIndexed()
			const element = getElementByIndex(this.selectorMap, index)
			const elemText = this.elementTextMap.get(index)
			await clickElement(element)

			// Handle links that open in new tabs
			if (isAnchorElement(element) && element.target === '_blank') {
				return {
					success: true,
					message: `✅ Clicked element (${elemText ?? index}). ⚠️ Link opened in a new tab.`,
				}
			}

			return {
				success: true,
				message: `✅ Clicked element (${elemText ?? index}).`,
			}
		} catch (error) {
			return {
				success: false,
				message: `❌ Failed to click element: ${error}`,
			}
		}
	}

	/**
	 * Input text into element by index
	 */
	async inputText(index: number, text: string): Promise<ActionResult> {
		try {
			this.assertIndexed()
			const element = getElementByIndex(this.selectorMap, index)
			const elemText = this.elementTextMap.get(index)
			await inputTextElement(element, text)

			return {
				success: true,
				message: `✅ Input text (${text}) into element (${elemText ?? index}).`,
			}
		} catch (error) {
			return {
				success: false,
				message: `❌ Failed to input text: ${error}`,
			}
		}
	}

	/**
	 * Select dropdown option by index and option text
	 */
	async selectOption(index: number, optionText: string): Promise<ActionResult> {
		try {
			this.assertIndexed()
			const element = getElementByIndex(this.selectorMap, index)
			const elemText = this.elementTextMap.get(index)
			await selectOptionElement(element as HTMLSelectElement, optionText)

			return {
				success: true,
				message: `✅ Selected option (${optionText}) in element (${elemText ?? index}).`,
			}
		} catch (error) {
			return {
				success: false,
				message: `❌ Failed to select option: ${error}`,
			}
		}
	}

	/**
	 * Scroll vertically
	 */
	async scroll(options: {
		down: boolean
		numPages: number
		pixels?: number
		index?: number
	}): Promise<ActionResult> {
		try {
			const { down, numPages, pixels, index } = options

			this.assertIndexed()

			const scrollAmount = (pixels ?? numPages * window.innerHeight) * (down ? 1 : -1)

			const element = index !== undefined ? getElementByIndex(this.selectorMap, index) : null

			const message = await scrollVertically(scrollAmount, element)

			return {
				success: true,
				message,
			}
		} catch (error) {
			return {
				success: false,
				message: `❌ Failed to scroll: ${error}`,
			}
		}
	}

	/**
	 * Scroll horizontally
	 */
	async scrollHorizontally(options: {
		right: boolean
		pixels: number
		index?: number
	}): Promise<ActionResult> {
		try {
			const { right, pixels, index } = options

			this.assertIndexed()

			const scrollAmount = pixels * (right ? 1 : -1)

			const element = index !== undefined ? getElementByIndex(this.selectorMap, index) : null

			const message = await scrollHorizontally(scrollAmount, element)

			return {
				success: true,
				message,
			}
		} catch (error) {
			return {
				success: false,
				message: `❌ Failed to scroll horizontally: ${error}`,
			}
		}
	}

	/**
	 * Extract table(s) from the current page and convert to structured format.
	 * Runs directly in content script context - no messaging overhead.
	 */
	async extractTable(options?: {
		format?: 'markdown' | 'json' | 'csv'
		tableIndex?: number
		includeHeaders?: boolean
		maxRows?: number
		includeCaption?: boolean
	}): Promise<ActionResult> {
		try {
			const format = options?.format ?? 'markdown'
			const targetIndex = options?.tableIndex
			const includeHeaders = options?.includeHeaders !== false
			const maxRows = options?.maxRows
			const includeCaption = options?.includeCaption !== false

			const allTables = document.querySelectorAll('table')
			const tablesToProcess =
				targetIndex !== undefined
					? allTables[targetIndex]
						? [allTables[targetIndex]]
						: []
					: Array.from(allTables)

			if (tablesToProcess.length === 0) {
				return {
					success: false,
					message: JSON.stringify({
						error:
							'No table(s) found on page' +
							(targetIndex !== undefined ? ' at index ' + targetIndex : ''),
					}),
				}
			}

			/**
			 * Normalize cell text content by collapsing whitespace characters
			 * (newlines, tabs, multiple spaces) that come from nested HTML elements.
			 */
			function normalizeCellText(cell: HTMLElement): string {
				return (cell.textContent ?? '')
					.replace(/[\r\n\t]+/g, ' ') // collapse newlines/tabs to single space
					.replace(/\s{2,}/g, ' ') // collapse multiple spaces
					.trim()
			}

			/**
			 * Parse HTML table into a 2D string matrix, correctly handling
			 * colspan and rowspan merged cells, including tfoot rows.
			 */
			function parseTableToMatrix(table: HTMLTableElement): string[][] {
				const matrix: (string | null)[][] = []
				const rowSpanCount: number[] = []

				const allRows = table.querySelectorAll(
					':scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr'
				)

				for (const tr of Array.from(allRows)) {
					const rowIdx = matrix.length
					if (!matrix[rowIdx]) matrix[rowIdx] = []
					const row = matrix[rowIdx]

					let colIdx = 0
					// Advance past columns occupied by rowspans from above
					while (rowSpanCount[colIdx] > 0) {
						row.push('__ROWSPAN__')
						rowSpanCount[colIdx]--
						colIdx++
					}

					const cells = tr.querySelectorAll('td, th')
					for (const cell of Array.from(cells)) {
						// Skip columns still occupied by rowspans
						while (rowSpanCount[colIdx] > 0) {
							row.push('__ROWSPAN__')
							rowSpanCount[colIdx]--
							colIdx++
						}

						const text = normalizeCellText(cell as HTMLElement)
						const colspan = parseInt(cell.getAttribute('colspan') || '1', 10)
						const rowspan = parseInt(cell.getAttribute('rowspan') || '1', 10)

						// Fill current cell and colspan duplicates
						for (let c = 0; c < colspan; c++) {
							row[colIdx + c] = c === 0 ? text : '__COLSPAN__'
						}

						// Register rowspan for cells below
						if (rowspan > 1) {
							for (let c = 0; c < colspan; c++) {
								rowSpanCount[colIdx + c] = (rowSpanCount[colIdx + c] || 0) + (rowspan - 1)
							}
						}

						colIdx += colspan
					}
				}

				// Clean up placeholders → plain string[][]
				return matrix.map((row) =>
					row.map((cell) => (cell === '__ROWSPAN__' || cell === '__COLSPAN__' ? '' : (cell ?? '')))
				)
			}

			const results: any[] = []

			tablesToProcess.forEach((table, idx) => {
				const actualIndex = targetIndex !== undefined ? targetIndex : idx

				let caption = ''
				if (includeCaption) {
					const captionEl = table.caption || table.querySelector('caption')
					if (captionEl) caption = captionEl.textContent.trim()
				}

				// Matrix-based parsing with colspan/rowspan + tfoot support
				const rawMatrix = parseTableToMatrix(table)
				if (rawMatrix.length === 0) return

				// Collect all row elements for header mapping
				const allRowEls = table.querySelectorAll(
					':scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr'
				)

				// Separate headers from data
				const headers: string[][] = []
				let dataStartRow = 0

				if (includeHeaders) {
					const thead = table.querySelector('thead')
					if (thead) {
						const theadRows = thead.querySelectorAll('tr')
						dataStartRow = theadRows.length
						for (const tr of Array.from(theadRows)) {
							const rowIdx = Array.from(allRowEls).indexOf(tr)
							if (rowIdx >= 0 && rowIdx < rawMatrix.length) {
								headers.push(rawMatrix[rowIdx])
							}
						}
					} else {
						// Fallback: first row if it contains th elements
						const firstRow = rawMatrix[0]
						const firstTr = table.querySelector('tr')
						if (firstTr && firstTr.querySelectorAll('th').length > 0) {
							headers.push(firstRow)
							dataStartRow = 1
						}
					}
				}

				// Collect data rows (including tfoot as data rows)
				const tfoot = table.querySelector('tfoot')
				const tfootRowCount = tfoot ? tfoot.querySelectorAll('tr').length : 0
				const dataRows: string[][] = []
				const maxRowsVal = maxRows ?? Infinity
				const dataEndRow = tfoot ? rawMatrix.length - tfootRowCount : rawMatrix.length

				for (let r = dataStartRow; r < dataEndRow; r++) {
					if (dataRows.length >= maxRowsVal) break
					if (rawMatrix[r].some((cell) => cell.length > 0)) {
						dataRows.push(rawMatrix[r])
					}
				}

				// Append tfoot rows as data (they contain totals/summaries)
				if (tfoot && includeHeaders) {
					const tfootStartRow = rawMatrix.length - tfootRowCount
					for (let r = tfootStartRow; r < rawMatrix.length; r++) {
						if (dataRows.length >= maxRowsVal) break
						if (rawMatrix[r].some((cell) => cell.length > 0)) {
							dataRows.push(rawMatrix[r])
						}
					}
				}

				results.push({
					index: actualIndex,
					caption: caption || undefined,
					headers,
					data: dataRows,
					rowCount: dataRows.length,
					colCount: dataRows[0]?.length || headers[0]?.length || 0,
				})
			})

			const parsed = { tableCount: results.length, tables: results }

			// Format output based on requested format
			if (format === 'json') {
				const metadata = {
					sourceUrl: window.location.href,
					pageTitle: document.title,
					extractedAt: new Date().toISOString(),
					totalTables: parsed.tableCount,
				}
				return {
					success: true,
					message: `✅ Extracted ${parsed.tableCount} table(s):\n\`\`\`json\n${JSON.stringify({ metadata, tables: parsed.tables }, null, 2)}\n\`\`\``,
				}
			}

			if (format === 'csv') {
				const BOM = '\uFEFF' // UTF-8 BOM for Excel compatibility
				let csv = BOM
				parsed.tables.forEach((table: any) => {
					if (csv.length > BOM.length) csv += '\n' // Separate multiple tables
					if (table.caption) csv += `# ${table.caption}\n`

					// Merge multi-row headers for CSV
					let finalHeaders = table.headers?.[0] || []
					if (table.headers?.length > 1) {
						const base = [...finalHeaders]
						for (let r = 1; r < table.headers.length; r++) {
							for (let c = 0; c < base.length; c++) {
								const val = table.headers[r][c]?.trim()
								if (val && val !== '') base[c] = (base[c] ? base[c] + ' - ' : '') + val
							}
						}
						finalHeaders = base
					}

					if (finalHeaders.length > 0) {
						csv += finalHeaders.map((v) => `"${(v || '').replace(/"/g, '""')}"`).join(',') + '\n'
					}
					table.data.forEach((row: string[]) => {
						csv += row.map((v) => `"${(v || '').replace(/"/g, '""')}"`).join(',') + '\n'
					})
				})
				return {
					success: true,
					message: `✅ Extracted ${parsed.tableCount} table(s):\n\n${csv.trimEnd()}`,
				}
			}

			// Default: Markdown format with multi-row header merge
			let md = ''
			parsed.tables.forEach((table: any) => {
				if (table.caption) md += `### ${table.caption}\n\n`

				// Handle multi-row headers: merge into single header row
				let finalHeaders: string[]
				if (table.headers?.length > 1) {
					const baseHeader = [...(table.headers[0] || [])]
					for (let r = 1; r < table.headers.length; r++) {
						for (let c = 0; c < baseHeader.length; c++) {
							const val = table.headers[r][c]?.trim()
							if (val && val !== '') {
								baseHeader[c] = (baseHeader[c] ? baseHeader[c] + ' - ' : '') + val
							}
						}
					}
					finalHeaders = baseHeader
				} else {
					finalHeaders = table.headers?.[0] || []
				}

				const colCount = Math.max(finalHeaders.length, table.data[0]?.length || 0)
				if (colCount === 0) return

				// Write merged header row
				while (finalHeaders.length < colCount) finalHeaders.push('')
				md += '| ' + finalHeaders.join(' | ') + ' |\n'
				md += '| ' + Array(colCount).fill('---').join(' | ') + ' |\n'

				// Write data rows
				table.data.forEach((row: string[]) => {
					while (row.length < colCount) row.push('')
					md += '| ' + row.join(' | ') + ' |\n'
				})
				md += '\n'
			})

			const totalRows = parsed.tables.reduce((sum: number, t: any) => sum + t.rowCount, 0)
			return {
				success: true,
				message: `✅ Successfully extracted ${parsed.tableCount} table(s) with ${totalRows} total rows:\n\n${md.trim()}`,
			}
		} catch (error) {
			return {
				success: false,
				message: JSON.stringify({ error: `Error extracting table: ${error}` }),
			}
		}
	}

	/**
	 * Execute arbitrary JavaScript on the page
	 */
	async executeJavascript(script: string): Promise<ActionResult> {
		try {
			// Wrap script in async function to support await
			const asyncFunction = eval(`(async () => { ${script} })`)
			const result = await asyncFunction()
			return {
				success: true,
				message: `✅ Executed JavaScript. Result: ${result}`,
			}
		} catch (error) {
			return {
				success: false,
				message: `❌ Error executing JavaScript: ${error}`,
			}
		}
	}

	// ======= Mask Operations =======

	/**
	 * Show the visual mask overlay.
	 * Only works after mask is setup.
	 */
	async showMask(): Promise<void> {
		await this.maskReady
		this.mask?.show()
	}

	/**
	 * Hide the visual mask overlay.
	 * Only works after mask is setup.
	 */
	async hideMask(): Promise<void> {
		await this.maskReady
		this.mask?.hide()
	}

	/**
	 * Dispose and clean up resources
	 */
	dispose(): void {
		dom.cleanUpHighlights()
		this.flatTree = null
		this.selectorMap.clear()
		this.elementTextMap.clear()
		this.simplifiedHTML = '<EMPTY>'
		this.isIndexed = false
		this.mask?.dispose()
		this.mask = null
	}
}

export * from './actions'
