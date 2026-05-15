/**
 * Session-level export utilities — supports Markdown, JSON, HTML, PDF, Word (.docx), Excel (.xlsx),
 * and Full Debug formats (MD/JSON/XLSX) that include complete call records (HistoricalEvent[]).
 *
 * Aggregates an entire conversation (multiple ChatTurns + associated Sessions) into a single export.
 * Reuses result-export.ts helpers where possible (markdownToHtml, HTML_TEMPLATE, etc.).
 */
// ─── Word (.docx) ─────────────────────────────────────────
import {
	AlignmentType,
	BorderStyle,
	Document,
	HeadingLevel,
	type IRunOptions,
	Packer,
	Paragraph,
	TextRun,
	convertInchesToTwip,
} from 'docx'
import * as XLSX from 'xlsx'

import type { DataTable } from './csv-export'
import type { ChatTurn, ConversationRecord, SessionRecord } from './db'
import { getSessionsByConversation } from './db'
import {
	HTML_TEMPLATE,
	exportPdf,
	markdownToHtml,
	parseMarkdownToDocxChildren,
} from './result-export'
import { downloadBlob } from './result-export'

// ─── Types ───────────────────────────────────────────────

export type SessionExportFormat =
	| 'session-md'
	| 'session-json'
	| 'session-html'
	| 'session-pdf'
	| 'session-docx'
	| 'session-excel'
	// ── Full debug formats (include HistoricalEvent[]) ──
	| 'full-debug-md'
	| 'full-debug-json'
	| 'full-debug-xlsx'

export interface SessionExportData {
	title: string
	turns: ChatTurn[]
	createdAt: number
	lastActiveAt: number
	/** Quick-extract turns (non-LLM table extractions) */
	quickExtracts?: QuickExtractRecord[]
}

/** A single quick-extract record for session export */
export interface QuickExtractRecord {
	id: string
	url: string
	timestamp: number
	result?: string
	error?: string
}

/** A single turn enriched with its full execution events (lighter than DetailedTurn) */
export interface EnrichedTurn {
	turn: ChatTurn
	events: import('@page-agent/core').HistoricalEvent[]
}

/** SessionExportData enriched with per-turn HistoricalEvent[] for JSON export */
export interface EnrichedSessionExportData extends SessionExportData {
	/** Each chat turn paired with its full execution events */
	enrichedTurns: EnrichedTurn[]
}

/** Build SessionExportData from a ConversationRecord */
export function fromConversation(conv: ConversationRecord): SessionExportData {
	return {
		title: conv.title,
		turns: conv.turns,
		createdAt: conv.createdAt,
		lastActiveAt: conv.lastActiveAt,
	}
}

/**
 * Build EnrichedSessionExportData by loading associated SessionRecords.
 * Each turn is paired with its full HistoricalEvent[] from SessionRecord.history.
 * Use this for JSON export to include complete call records.
 */
export async function buildEnrichedExportData(
	conv: ConversationRecord
): Promise<EnrichedSessionExportData> {
	const base = fromConversation(conv)

	// Load all sessions linked to this conversation
	const sessions = await getSessionsByConversation(conv.id)

	// Pair each ChatTurn with its SessionRecord history (match by order)
	const enrichedTurns: EnrichedTurn[] = base.turns.map((turn, idx) => ({
		turn,
		events: sessions[idx]?.history ?? [],
	}))

	return { ...base, enrichedTurns }
}

// ── Full Debug Types ─────────────────────────────────────

/** A single turn enriched with its full execution session */
export interface DetailedTurn {
	turn: ChatTurn
	session?: SessionRecord
	events: import('@page-agent/core').HistoricalEvent[]
}

/** Statistics computed from full session data */
export interface SessionStats {
	totalSteps: number
	totalObservations: number
	totalRetries: number
	errorCount: number
	stoppedOrInterrupted: boolean
	totalPromptTokens: number
	totalCompletionTokens: number
	totalTokens: number
}

/** Complete export data including call records for debugging */
export interface FullSessionExportData extends SessionExportData {
	/** Each chat turn paired with its detailed execution events */
	detailedTurns: DetailedTurn[]
	/** Computed statistics across all turns */
	stats: SessionStats
}

/**
 * Build FullSessionExportData by loading associated SessionRecords.
 * Call this before using any full-debug-* format.
 */
export async function buildFullExportData(
	conv: ConversationRecord
): Promise<FullSessionExportData> {
	const base = fromConversation(conv)

	// Load all sessions linked to this conversation
	const sessions = await getSessionsByConversation(conv.id)

	// Pair each ChatTurn with its SessionRecord (match by order + timestamp proximity)
	const detailedTurns: DetailedTurn[] = base.turns.map((turn, idx) => {
		const session = sessions[idx]
		return {
			turn,
			session,
			events: session?.history ?? [],
		}
	})

	const stats = computeStats(detailedTurns)

	return { ...base, detailedTurns, stats }
}

/** Compute aggregate statistics from detailed turns */
function computeStats(detailedTurns: DetailedTurn[]): SessionStats {
	let totalSteps = 0
	let totalObservations = 0
	let totalRetries = 0
	let errorCount = 0
	let stoppedOrInterrupted = false
	let totalPromptTokens = 0
	let totalCompletionTokens = 0
	let totalTokens = 0

	for (const dt of detailedTurns) {
		for (const e of dt.events) {
			switch (e.type) {
				case 'step':
					totalSteps++
					totalPromptTokens += e.usage?.promptTokens ?? 0
					totalCompletionTokens += e.usage?.completionTokens ?? 0
					totalTokens += e.usage?.totalTokens ?? 0
					break
				case 'observation':
					totalObservations++
					break
				case 'retry':
					totalRetries++
					break
				case 'error':
					errorCount++
					break
			}
		}
		if (dt.session && (dt.session.status === 'stopped' || dt.session.status === 'interrupted')) {
			stoppedOrInterrupted = true
		}
	}

	return {
		totalSteps,
		totalObservations,
		totalRetries,
		errorCount,
		stoppedOrInterrupted,
		totalPromptTokens,
		totalCompletionTokens,
		totalTokens,
	}
}

// ─── Shared helpers ──────────────────────────────────────

function sanitizeFilename(name: string, maxLen = 40): string {
	return name
		.trim()
		.toLowerCase()
		.replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, maxLen)
}

function formatTimestamp(): string {
	const now = new Date()
	const pad = (n: number) => n.toString().padStart(2, '0')
	return (
		pad(now.getFullYear()) +
		'-' +
		pad(now.getMonth() + 1) +
		'-' +
		pad(now.getDate()) +
		'_' +
		pad(now.getHours()) +
		'-' +
		pad(now.getMinutes()) +
		'-' +
		pad(now.getSeconds())
	)
}

function buildSessionFilename(title: string, ext: string): string {
	const prefix = 'session-' + sanitizeFilename(title)
	return prefix + '-' + formatTimestamp() + '.' + ext
}

function formatDate(ts: number): string {
	return new Date(ts).toLocaleString('zh-CN')
}

function truncateUrlForExcel(url: string, maxLen = 45): string {
	try {
		const u = new URL(url)
		const path =
			u.pathname.length > 10 ? u.pathname.slice(0, maxLen - u.hostname.length) : u.pathname
		return u.hostname + path
	} catch {
		return url.slice(0, maxLen)
	}
}

// ─── Markdown (.md) — aggregate all turns into one MD ───

export function sessionToMarkdown(data: SessionExportData): string {
	const lines: string[] = []

	const qeCount = data.quickExtracts?.length ?? 0
	const totalItems = data.turns.length + qeCount

	lines.push(`# ${data.title}`)
	lines.push('')
	lines.push(`> 导出时间：${formatDate(new Date().getTime())}`)
	lines.push(
		`> 会话创建：${formatDate(data.createdAt)} | 最后活跃：${formatDate(data.lastActiveAt)}`
	)
	lines.push(`> 共 ${data.turns.length} 轮对话${qeCount > 0 ? ` · ${qeCount} 次快速提取` : ''}`)
	lines.push('')
	lines.push('---')
	lines.push('')

	// ── Quick Extract sections (non-LLM, rendered first) ──
	if (qeCount > 0) {
		for (let i = 0; i < qeCount; i++) {
			const qe = data.quickExtracts![i]
			lines.push(`## 快速提取 #${i + 1}`)
			if (qe.url) lines.push(`**页面**：${qe.url}`)
			lines.push(
				`**时间**：${formatDate(qe.timestamp)} | **状态**：${qe.result ? '✅ 成功' : '❌ 失败'}`
			)
			lines.push('')

			if (qe.error && !qe.result) {
				lines.push(`> ❌ ${qe.error}`)
				lines.push('')
			}
			if (qe.result) {
				lines.push(qe.result)
				lines.push('')
			}

			lines.push('---')
			lines.push('')
		}

		if (data.turns.length > 0) {
			lines.push('---')
			lines.push('> 以下为 LLM 对话记录')
			lines.push('')
		}
	}

	// ── LLM Conversation turns ──
	for (let i = 0; i < data.turns.length; i++) {
		const turn = data.turns[i]
		lines.push(`## 第 ${i + 1} 轮：${turn.task}`)
		lines.push('')
		lines.push(
			`**状态**：${turn.success ? '✅ 成功' : '❌ 失败'} | **时间**：${formatDate(turn.timestamp)}`
		)
		if (turn.stepCount != null) lines.push(`**步骤数**：${turn.stepCount}`)
		lines.push('')
		lines.push(turn.result)
		lines.push('')
		lines.push('---')
		lines.push('')
	}

	return lines.join('\n')
}

export function exportSessionMd(data: SessionExportData): void {
	const md = sessionToMarkdown(data)
	const filename = buildSessionFilename(data.title, 'md')
	const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
	downloadBlob(blob, filename)
}

// ─── JSON — raw record (with full events when enriched) ─────

export function exportSessionJson(
	data: SessionExportData,
	enrichedData?: EnrichedSessionExportData
): void {
	const exportObj: Record<string, unknown> = {
		title: data.title,
		createdAt: data.createdAt,
		lastActiveAt: data.lastActiveAt,
		exportedAt: new Date().toISOString(),
		turns: data.turns.map((turn) => ({
			task: turn.task,
			result: turn.result,
			success: turn.success,
			id: turn.id,
			timestamp: turn.timestamp,
			stepCount: turn.stepCount ?? 0,
		})),
	}

	// Include quick-extract records
	if (data.quickExtracts && data.quickExtracts.length > 0) {
		exportObj.quickExtracts = data.quickExtracts.map((qe) => ({
			id: qe.id,
			url: qe.url,
			timestamp: qe.timestamp,
			result: qe.result ?? null,
			error: qe.error ?? null,
		}))
	}

	// Embed full events when enriched data is available
	if (enrichedData && enrichedData.enrichedTurns.length > 0) {
		exportObj.turns = enrichedData.enrichedTurns.map((et) => ({
			task: et.turn.task,
			result: et.turn.result,
			success: et.turn.success,
			id: et.turn.id,
			timestamp: et.turn.timestamp,
			stepCount: et.turn.stepCount ?? 0,
			eventCount: et.events.length,
			events: et.events,
		}))
	}

	const json = JSON.stringify(exportObj, null, 2)
	const filename = buildSessionFilename(data.title, 'json')
	const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
	downloadBlob(blob, filename)
}

// ─── HTML ────────────────────────────────────────────────

export function exportSessionHtml(data: SessionExportData): void {
	const bodyContent = markdownToHtml(sessionToMarkdown(data))
	const fullHtml = HTML_TEMPLATE(data.title + ' — 完整会话', bodyContent)
	const filename = buildSessionFilename(data.title, 'html')
	const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' })
	downloadBlob(blob, filename)
}

// ─── PDF ─────────────────────────────────────────────────

export async function exportSessionPdf(data: SessionExportData): Promise<void> {
	// Reuse single-result PDF logic but with aggregated MD text
	await exportPdf({ text: sessionToMarkdown(data), task: data.title })
}

export async function exportSessionDocx(data: SessionExportData): Promise<void> {
	const children = parseMarkdownToDocxChildren(sessionToMarkdown(data))

	const doc = new Document({
		sections: [
			{
				properties: {
					page: {
						margin: {
							top: convertInchesToTwip(1),
							right: convertInchesToTwip(1),
							bottom: convertInchesToTwip(1),
							left: convertInchesToTwip(1),
						},
					},
				},
				children: [
					// Title
					new Paragraph({
						children: [new TextRun({ text: data.title, bold: true, size: 36, color: '1a1a1a' })],
						heading: HeadingLevel.TITLE,
						alignment: AlignmentType.CENTER,
						spacing: { after: 200 },
						border: { bottom: { color: '6366f1', space: 1, style: BorderStyle.SINGLE, size: 12 } },
					}),
					new Paragraph({
						children: [
							new TextRun({
								text: `导出时间：${new Date().toLocaleString('zh-CN')}  ·  共 ${data.turns.length} 轮对话`,
								color: '999999',
								size: 18,
							}),
						],
						alignment: AlignmentType.CENTER,
						spacing: { after: 400 },
					}),
				].concat(children),
			},
		],
	})

	const blob = await Packer.toBlob(doc)
	const filename = buildSessionFilename(data.title, 'docx')
	downloadBlob(blob, filename)
}

// ─── Excel — all tables as separate sheets ───────────────

/**
 * Parse a markdown table string into DataTable
 * Expects raw table text including header + separator + rows
 */
function parseMarkdownTable(tableText: string): DataTable | null {
	const lines = tableText.trim().split('\n')
	if (lines.length < 2) return null

	function parseCells(ln: string): string[] {
		return ln
			.split('|')
			.filter(function (_c, i, arr) {
				return i > 0 && i < arr.length - 1
			})
			.map(function (c) {
				return c.trim()
			})
	}

	const headers = parseCells(lines[0])
	if (headers.length === 0) return null

	// Skip separator line (index 1), parse data rows
	const rows: Record<string, string>[] = []
	for (let i = 2; i < lines.length; i++) {
		const cells = parseCells(lines[i])
		if (cells.length === 0) continue
		const row: Record<string, string> = {}
		for (let j = 0; j < headers.length; j++) {
			row[headers[j]] = cells[j] ?? ''
		}
		rows.push(row)
	}

	if (rows.length === 0) return null

	return { headers, rows }
}

/**
 * Extract all markdown tables from a session's turns
 */
export function extractAllTablesFromSession(
	turns: ChatTurn[],
	quickExtracts?: QuickExtractRecord[]
): DataTable[] {
	const tables: DataTable[] = []
	// Match markdown tables: header | sep | body
	const tablePattern = /^(\|.+\|)\n(\|[-:| ]+\|)\n((?:\|.+\|\n?)*)/gm

	for (const turn of turns) {
		let match: RegExpExecArray | null
		while ((match = tablePattern.exec(turn.result)) !== null) {
			const table = parseMarkdownTable(match[0])
			if (table) tables.push(table)
		}
	}

	// Also extract tables from quick-extract results
	for (const qe of quickExtracts ?? []) {
		if (!qe.result) continue
		let match: RegExpExecArray | null
		tablePattern.lastIndex = 0 // Reset regex state
		while ((match = tablePattern.exec(qe.result)) !== null) {
			const table = parseMarkdownTable(match[0])
			if (table) tables.push(table)
		}
	}

	return tables
}

/**
 * Build a summary sheet for the Excel workbook
 */
function buildSummarySheet(data: SessionExportData): XLSX.WorkSheet {
	const qeCount = data.quickExtracts?.length ?? 0
	const aoa: unknown[][] = [
		['会话信息', ''],
		['标题', data.title],
		['对话轮数', String(data.turns.length)],
		['快速提取次数', String(qeCount)],
		['创建时间', formatDate(data.createdAt)],
		['最后活跃', formatDate(data.lastActiveAt)],
		['导出时间', formatDate(new Date().getTime())],
		[],
		['轮次摘要', '', '', ''],
		['序号', '任务', '状态', '时间'],
	]

	for (const [i, t] of data.turns.entries()) {
		aoa.push([i + 1, t.task, t.success ? '成功' : '失败', formatDate(t.timestamp)])
	}

	// Quick extract rows
	if (qeCount > 0) {
		aoa.push([])
		aoa.push(['快速提取记录', '', '', ''])
		for (let i = 0; i < qeCount; i++) {
			const qe = data.quickExtracts![i]
			aoa.push([
				`#${i + 1}`,
				qe.url ? truncateUrlForExcel(qe.url) : '一键提取表格',
				qe.result ? '✅ 成功' : '❌ 失败',
				formatDate(qe.timestamp),
			])
		}
	}

	const ws = XLSX.utils.aoa_to_sheet(aoa)

	// Column widths
	ws['!cols'] = [
		{ wch: 8 }, // 序号/标签列
		{ wch: 50 }, // 任务/标题列
		{ wch: 10 }, // 状态列
		{ wch: 22 }, // 时间列
	]

	return ws
}

/**
 * Build worksheet from a DataTable with auto column widths & filter
 */
function dataTableToWorksheet(table: DataTable, index: number): XLSX.WorkSheet {
	const aoa: unknown[][] = [table.headers]
	for (const row of table.rows) {
		aoa.push(table.headers.map((h) => row[h] ?? ''))
	}

	const ws = XLSX.utils.aoa_to_sheet(aoa)

	// Auto column widths
	const colWidths: { wch?: number }[] = []
	for (const header of table.headers) {
		let maxLen = (header ?? '').length
		for (const row of table.rows) {
			maxLen = Math.max(maxLen, (row[header] ?? '').length)
		}
		colWidths.push({ wch: Math.min(Math.max(maxLen + 2, 10), 60) })
	}
	ws['!cols'] = colWidths

	// Auto filter
	if (table.rows.length > 0) {
		ws['!autofilter'] = {
			ref: `A1:${XLSX.utils.encode_col(table.headers.length - 1)}${table.rows.length + 1}`,
		}
	}

	return ws
}

export function exportSessionExcel(data: SessionExportData): void {
	const tables = extractAllTablesFromSession(data.turns, data.quickExtracts)
	const wb = XLSX.utils.book_new()

	// Sheet 1: Summary
	XLSX.utils.book_append_sheet(wb, buildSummarySheet(data), 'Summary')

	// Sheet 2..N: Each table gets its own sheet
	tables.forEach((table, i) => {
		// Excel sheet name max 31 chars, no special chars
		let sheetName = `Table_${i + 1}`
		// Try to use first header as hint
		if (table.headers.length > 0 && table.headers[0]) {
			const hint = table.headers[0].replace(/[\\/?*[\]:]/g, '_').slice(0, 20)
			sheetName = `T${i + 1}_${hint}`
		}
		sheetName = sheetName.slice(0, 31)
		XLSX.utils.book_append_sheet(wb, dataTableToWorksheet(table, i), sheetName)
	})

	const filename = buildSessionFilename(data.title, 'xlsx')
	XLSX.writeFile(wb, filename, { bookType: 'xlsx' })
}

// ─── Full Debug: Markdown ────────────────────────────────

/**
 * Render a single HistoricalEvent as markdown text for the debug report.
 */
function renderEventMarkdown(event: import('@page-agent/core').HistoricalEvent): string {
	const lines: string[] = []

	switch (event.type) {
		case 'step': {
			lines.push(`#### 步骤 #${event.stepIndex + 1} — ${event.action.name}`)
			lines.push('')
			// Reflection (AgentReflection fields: evaluation_previous_goal, memory, next_goal)
			if (
				event.reflection?.evaluation_previous_goal ||
				event.reflection?.memory ||
				event.reflection?.next_goal
			) {
				lines.push(`**Reflection**：`)
				if (event.reflection.evaluation_previous_goal)
					lines.push(`- 评估上一目标：${event.reflection.evaluation_previous_goal}`)
				if (event.reflection.memory) lines.push(`- 记忆：${event.reflection.memory}`)
				if (event.reflection.next_goal) lines.push(`- 下一目标：${event.reflection.next_goal}`)
				lines.push('')
			}
			// Action
			lines.push(`**输入**：\`\`\`json\n${JSON.stringify(event.action.input, null, 2)}\n\`\`\``)
			lines.push(`**输出**：\`\`\`\n${event.action.output}\n\`\`\``)
			// Token usage
			if (event.usage) {
				lines.push(
					`**Token 用量**：prompt=${event.usage.promptTokens} | completion=${event.usage.completionTokens} | total=${event.usage.totalTokens}`
				)
			}
			// Raw data (collapsible)
			if (event.rawRequest) {
				lines.push('')
				lines.push(
					`<details><summary>⚠️ 原始请求</summary>\n\`\`\`json\n${JSON.stringify(event.rawRequest, null, 2)}\n\`\`\`\n</details>`
				)
			}
			if (event.rawResponse) {
				lines.push('')
				lines.push(
					`<details><summary>⚠️ 原始响应</summary>\n\`\`\`json\n{typeof event.rawResponse === 'string' ? event.rawResponse : JSON.stringify(event.rawResponse, null, 2)}\n\`\`\`\n</details>`
				)
			}
			break
		}
		case 'observation':
			lines.push('#### 📋 观察记录')
			lines.push('')
			lines.push(event.content)
			break
		case 'retry':
			lines.push(`- **消息**：${event.message}`)
			lines.push(`- **进度**：第 ${event.attempt}/${event.maxAttempts} 次`)
			break
		case 'error':
			lines.push('#### ❌ 错误')
			lines.push(`- **消息**：${event.message}`)
			if (event.rawResponse) {
				lines.push('')
				lines.push(
					`<details><summary>原始响应</summary>\n\`\`\`json\n{typeof event.rawResponse === 'string' ? event.rawResponse : JSON.stringify(event.rawResponse, null, 2)}\n\`\`\`\n</details>`
				)
			}
			break
		case 'user_takeover':
			lines.push('#### 👤 用户接管')
			lines.push('用户在此步骤接管了控制权。')
			break
	}

	return lines.join('\n')
}

/**
 * Generate a comprehensive debug markdown report with all call records.
 */
export function fullSessionToMarkdown(data: FullSessionExportData): string {
	const lines: string[] = []

	lines.push(`# 🔍 ${data.title} — 完整调试报告`)
	lines.push('')
	lines.push(`> 导出时间：${formatDate(new Date().getTime())}`)
	lines.push(
		`> 会话创建：${formatDate(data.createdAt)} | 最后活跃：${formatDate(data.lastActiveAt)}`
	)
	lines.push(
		`> 共 **${data.turns.length}** 轮对话 · **${data.stats.totalSteps}** 个步骤 · **${data.stats.errorCount}** 个错误 · **${data.stats.totalRetries}** 次重试`
	)
	if (data.stats.stoppedOrInterrupted) lines.push(`> ⚠️ **此会话包含被中止或中断的轮次**`)
	lines.push('')

	// ── Statistics summary table ──
	lines.push('## 📊 统计概览')
	lines.push('')
	lines.push('| 指标 | 数值 |')
	lines.push('|------|------|')
	lines.push(`| 总步骤数 | ${data.stats.totalSteps} |`)
	lines.push(`| 观察记录 | ${data.stats.totalObservations} |`)
	lines.push(`| 重试次数 | ${data.stats.totalRetries} |`)
	lines.push(`| 错误数量 | ${data.stats.errorCount} |`)
	lines.push(`| Prompt Tokens | ${data.stats.totalPromptTokens.toLocaleString()} |`)
	lines.push(`| Completion Tokens | ${data.stats.totalCompletionTokens.toLocaleString()} |`)
	lines.push(`| Total Tokens | ${data.stats.totalTokens.toLocaleString()} |`)
	lines.push('')

	// ── Error summary table (if any errors exist) ──
	const allErrors: {
		turnIdx: number
		task: string
		event: import('@page-agent/core').AgentErrorEvent
	}[] = []
	for (let i = 0; i < data.detailedTurns.length; i++) {
		const dt = data.detailedTurns[i]
		for (const e of dt.events) {
			if (e.type === 'error') {
				allErrors.push({ turnIdx: i, task: dt.turn.task, event: e })
			}
		}
	}

	if (allErrors.length > 0) {
		lines.push('## ❌ 错误汇总')
		lines.push('')
		lines.push('| 序号 | 轮次 | 任务 | 错误信息 |')
		lines.push('|------|------|------|----------|')
		for (let i = 0; i < allErrors.length; i++) {
			const err = allErrors[i]
			lines.push(
				`| ${i + 1} | 第${err.turnIdx + 1}轮 | ${err.task.slice(0, 30)}${err.task.length > 30 ? '...' : ''} | ${err.event.message} |`
			)
		}
		lines.push('')
	}

	// ── Detailed turns with events ──
	lines.push('---')
	lines.push('')

	for (let i = 0; i < data.detailedTurns.length; i++) {
		const dt = data.detailedTurns[i]
		const statusIcon = dt.turn.success ? '✅' : '❌'
		const sessionStatus =
			dt.session?.status === 'stopped'
				? ' [已中止]'
				: dt.session?.status === 'interrupted'
					? ' [中断]'
					: ''
		lines.push(`## 第 ${i + 1} 轮：${dt.turn.task} ${statusIcon}${sessionStatus}`)
		lines.push('')
		lines.push(
			`**状态**：${dt.turn.success ? '成功' : '失败'} | **时间**：${formatDate(dt.turn.timestamp)} | **步骤数**：${dt.turn.stepCount ?? dt.events.filter((e) => e.type === 'step').length}`
		)
		if (dt.session) {
			lines.push(`**执行状态**：${dt.session.status} | **Session ID**：\`${dt.session.id}\``)
		}
		lines.push('')
		lines.push('### 结果摘要')
		lines.push('')
		lines.push(dt.turn.result)
		lines.push('')

		if (dt.events.length > 0) {
			lines.push('### 调用记录详情')
			lines.push('')
			for (const event of dt.events) {
				lines.push(renderEventMarkdown(event))
				lines.push('')
			}
		} else {
			lines.push('*无调用记录（可能数据未正确保存）*')
			lines.push('')
		}

		lines.push('---')
		lines.push('')
	}

	return lines.join('\n')
}

export async function exportFullDebugMd(data: FullSessionExportData): Promise<void> {
	const md = fullSessionToMarkdown(data)
	const filename = buildSessionFilename(data.title + '-debug', 'md')
	const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
	downloadBlob(blob, filename)
}

// ─── Full Debug: JSON ────────────────────────────────────

/**
 * Export complete session data as JSON including all HistoricalEvents.
 */
export function exportFullDebugJson(data: FullSessionExportData): void {
	const exportObj = {
		title: data.title,
		createdAt: data.createdAt,
		lastActiveAt: data.lastActiveAt,
		exportedAt: new Date().toISOString(),
		stats: data.stats,
		turns: data.turns,
		detailedTurns: data.detailedTurns.map((dt) => ({
			turn: dt.turn,
			sessionId: dt.session?.id,
			status: dt.session?.status,
			eventCount: dt.events.length,
			events: dt.events,
		})),
	}
	const json = JSON.stringify(exportObj, null, 2)
	const filename = buildSessionFilename(data.title + '-debug', 'json')
	const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
	downloadBlob(blob, filename)
}

// ─── Full Debug: Excel ───────────────────────────────────

/**
 * Build a detailed events sheet for a single turn's execution.
 */
function buildEventsSheet(
	turnIdx: number,
	task: string,
	events: import('@page-agent/core').HistoricalEvent[]
): XLSX.WorkSheet {
	const aoa: unknown[][] = [
		[`第${turnIdx + 1}轮: ${task.slice(0, 50)}${task.length > 50 ? '...' : ''}`],
		[],
		['序号', '类型', '详情', 'Token用量(P/C/T)', '时间'],
	]

	for (const [i, e] of events.entries()) {
		let detail = ''
		let tokens = ''

		switch (e.type) {
			case 'step': {
				detail = `${e.action.name} | 输入: ${JSON.stringify(e.action.input).slice(0, 100)} | 输出: ${e.action.output.slice(0, 100)}`
				if (e.reflection?.evaluation_previous_goal)
					detail += ` | 评估: ${e.reflection.evaluation_previous_goal.slice(0, 80)}`
				tokens = `${e.usage.promptTokens}/${e.usage.completionTokens}/${e.usage.totalTokens}`
				break
			}
			case 'observation':
				detail = e.content.slice(0, 200)
				break
			case 'retry':
				detail = `${e.message} (${e.attempt}/${e.maxAttempts})`
				break
			case 'error':
				detail = e.message
				break
			case 'user_takeover':
				detail = '用户接管'
				break
		}

		aoa.push([i + 1, e.type, detail, tokens])
	}

	const ws = XLSX.utils.aoa_to_sheet(aoa)
	ws['!cols'] = [
		{ wch: 6 }, // 序号
		{ wch: 14 }, // 类型
		{ wch: 80 }, // 详情
		{ wch: 20 }, // Token用量
		{ wch: 22 }, // 时间
	]
	return ws
}

/**
 * Build an error summary sheet.
 */
function buildErrorSummarySheet(data: FullSessionExportData): XLSX.WorkSheet | null {
	const errors: { turnIdx: number; task: string; message: string; status: string }[] = []

	for (let i = 0; i < data.detailedTurns.length; i++) {
		const dt = data.detailedTurns[i]
		for (const e of dt.events) {
			if (e.type === 'error') {
				errors.push({
					turnIdx: i,
					task: dt.turn.task,
					message: e.message,
					status: dt.session?.status ?? '',
				})
			}
		}
	}

	if (errors.length === 0) return null

	const aoa: unknown[][] = [['错误汇总'], [], ['序号', '轮次', '任务', '错误信息', '会话状态']]
	for (let i = 0; i < errors.length; i++) {
		const e = errors[i]
		aoa.push([i + 1, `第${e.turnIdx + 1}轮`, e.task, e.message, e.status])
	}

	const ws = XLSX.utils.aoa_to_sheet(aoa)
	ws['!cols'] = [{ wch: 6 }, { wch: 10 }, { wch: 40 }, { wch: 50 }, { wch: 14 }]
	return ws
}

/**
 * Export full debug data to Excel with multiple sheets:
 * - Summary: overview stats + turn list
 * - Errors (if any)
 * - Turn N Events: each turn's event detail
 */
export function exportFullDebugXlsx(data: FullSessionExportData): void {
	const wb = XLSX.utils.book_new()

	// Sheet 1: Summary (enhanced version)
	const summaryAoa: unknown[][] = [
		['调试报告概览', ''],
		['标题', data.title],
		['导出时间', formatDate(new Date().getTime())],
		['创建时间', formatDate(data.createdAt)],
		['最后活跃', formatDate(data.lastActiveAt)],
		[],
		['统计指标', '数值'],
		['总对话轮次', String(data.turns.length)],
		['总步骤数', String(data.stats.totalSteps)],
		['观察记录数', String(data.stats.totalObservations)],
		['重试次数', String(data.stats.totalRetries)],
		['错误数量', String(data.stats.errorCount)],
		['中止/中断', data.stats.stoppedOrInterrupted ? '是' : '否'],
		['Prompt Tokens', String(data.stats.totalPromptTokens)],
		['Completion Tokens', String(data.stats.totalCompletionTokens)],
		['Total Tokens', String(data.stats.totalTokens)],
		[],
		['轮次列表', '', '', '', ''],
		['序号', '任务', '状态', '步骤数', '时间', '会话状态'],
	]
	for (let i = 0; i < data.detailedTurns.length; i++) {
		const dt = data.detailedTurns[i]
		summaryAoa.push([
			i + 1,
			dt.turn.task,
			dt.turn.success ? '成功' : '失败',
			String(dt.turn.stepCount ?? dt.events.filter((e) => e.type === 'step').length),
			formatDate(dt.turn.timestamp),
			dt.session?.status ?? '-',
		])
	}

	const summaryWs = XLSX.utils.aoa_to_sheet(summaryAoa)
	summaryWs['!cols'] = [{ wch: 8 }, { wch: 50 }, { wch: 10 }, { wch: 8 }, { wch: 22 }, { wch: 14 }]
	XLSX.utils.book_append_sheet(wb, summaryWs, 'Summary')

	// Sheet 2: Errors (if any)
	const errorSheet = buildErrorSummarySheet(data)
	if (errorSheet) {
		XLSX.utils.book_append_sheet(wb, errorSheet, 'Errors')
	}

	// Sheet 3..N: Each turn's events
	for (let i = 0; i < data.detailedTurns.length; i++) {
		const dt = data.detailedTurns[i]
		if (dt.events.length === 0) continue
		const sheetName = `Turn_${i + 1}_Events`.slice(0, 31)
		XLSX.utils.book_append_sheet(wb, buildEventsSheet(i, dt.turn.task, dt.events), sheetName)
	}

	const filename = buildSessionFilename(data.title + '-debug', 'xlsx')
	XLSX.writeFile(wb, filename, { bookType: 'xlsx' })
}

// ─── Unified entry point ─────────────────────────────────

export const EXPORT_FORMATS = Object.freeze([
	{ format: 'session-md' as SessionExportFormat, label: '导出会话 (.md)', icon: '\u{1F4DD}' },
	{ format: 'session-json' as SessionExportFormat, label: '原始记录 (.json)', icon: '\u{1F4C4}' },
	{ format: 'session-html' as SessionExportFormat, label: '导出 HTML', icon: '\u{1F310}' },
	{ format: 'session-pdf' as SessionExportFormat, label: '导出 PDF', icon: '\u{1F4C4}' },
	{ format: 'session-docx' as SessionExportFormat, label: '导出 Word', icon: '\u{1F4D1}' },
	{ format: 'session-excel' as SessionExportFormat, label: '全部表格 → Excel', icon: '\u{1F4CA}' },
] as const)

/** Full debug formats that require loading SessionRecords (async data preparation) */
export const FULL_DEBUG_EXPORT_FORMATS = Object.freeze([
	{
		format: 'full-debug-md' as SessionExportFormat,
		label: '\u{1F50D} 完整调试报告 (.md)',
		icon: '\u{1F50D}',
	},
	{
		format: 'full-debug-json' as SessionExportFormat,
		label: '\u{1F4E6} 完整调试包 (.json)',
		icon: '\u{1F4E6}',
	},
	{
		format: 'full-debug-xlsx' as SessionExportFormat,
		label: '\u{1F4CA} 调试分析表 (.xlsx)',
		icon: '\u{1F4CA}',
	},
] as const)

// Keep old names for backward compatibility
/** @deprecated Use EXPORT_FORMATS instead */
export const SESSION_EXPORT_FORMATS = EXPORT_FORMATS
/** @deprecated Use FULL_DEBUG_EXPORT_FORMATS instead */
export const FULL_DEBUG_FORMATS = FULL_DEBUG_EXPORT_FORMATS

/**
 * Dispatch to the correct export handler based on format.
 * For standard formats, uses SessionExportData directly.
 * For full-debug formats, the caller must first call buildFullExportData() to get FullSessionExportData.
 * For session-json format, optionally accepts EnrichedSessionExportData to embed full events.
 */
export async function exportSession(
	format: SessionExportFormat,
	data: SessionExportData,
	fullData?: FullSessionExportData | EnrichedSessionExportData
): Promise<void> {
	switch (format) {
		case 'session-md':
			exportSessionMd(data)
			break
		case 'session-json':
			exportSessionJson(data, isEnrichedExportData(fullData) ? fullData : undefined)
			break
		case 'session-html':
			exportSessionHtml(data)
			break
		case 'session-pdf':
			await exportSessionPdf(data)
			break
		case 'session-docx':
			await exportSessionDocx(data)
			break
		case 'session-excel':
			exportSessionExcel(data)
			break
		// ── Full debug formats (require pre-built FullSessionExportData) ──
		case 'full-debug-md':
			if (!fullData || !isFullDebugData(fullData))
				throw new Error(
					'full-debug formats require FullSessionExportData — call buildFullExportData() first'
				)
			await exportFullDebugMd(fullData)
			break
		case 'full-debug-json':
			if (!fullData || !isFullDebugData(fullData))
				throw new Error(
					'full-debug formats require FullSessionExportData — call buildFullExportData() first'
				)
			exportFullDebugJson(fullData)
			break
		case 'full-debug-xlsx':
			if (!fullData || !isFullDebugData(fullData))
				throw new Error(
					'full-debug formats require FullSessionExportData — call buildFullExportData() first'
				)
			exportFullDebugXlsx(fullData)
			break
		default:
			throw new Error('Unsupported session export format: ' + format)
	}
}

/** Check if a format is a full-debug format that needs async data preparation */
export function isFullDebugFormat(format: SessionExportFormat): boolean {
	return format.startsWith('full-debug-')
}

/** Alias for isFullDebugFormat — matches naming in SessionExportButton */
export const isFullDebugExportFormat = isFullDebugFormat

/** Check if a format is a standard (non-debug) export format */
export function isExportFormat(format: SessionExportFormat): boolean {
	return !isFullDebugFormat(format)
}

/** Type guard: check if data is EnrichedSessionExportData (has enrichedTurns) */
function isEnrichedExportData(data: unknown): data is EnrichedSessionExportData {
	return !!data && typeof data === 'object' && 'enrichedTurns' in data
}

/** Type guard: check if data is FullSessionExportData (has detailedTurns + stats) */
function isFullDebugData(data: unknown): data is FullSessionExportData {
	return !!data && typeof data === 'object' && 'detailedTurns' in data && 'stats' in data
}
