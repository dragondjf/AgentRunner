import {
	AlertTriangle,
	ArrowLeft,
	CheckCircle2,
	ChevronDown,
	ChevronUp,
	Clock,
	Copy,
	Eye,
	FileDown,
	FileJson,
	FileText,
	FileType2,
	Globe,
	History,
	Loader2,
	Lock,
	RefreshCw,
	Shield,
	Trash2,
	X,
	XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ResultMarkdown } from '@/lib/md-renderer'
import { cn } from '@/lib/utils'

// ── Types ──

type ViewPage = 'export' | 'history'

type ExportStatus = 'idle' | 'detecting' | 'unsupported' | 'exporting' | 'success' | 'error'

type ExportStep = 'injecting' | 'extracting' | 'converting' | 'downloading'

interface ExportProgress {
	step: ExportStep
	progress: number
	message: string
}

interface DetectedPlatform {
	key: string
	name: string
	url: string
	title: string | null
	conversationCount: number | null
}

interface ExportResult {
	filename: string
	conversationCount: number
	platformName: string
	timestamp: number
	fileSize: string
}

interface HistoryEntry {
	id: string
	filename: string
	platformName: string
	conversationCount: number
	timestamp: number
	fileSize: string
	url: string
	markdown?: string
	rawData?: any
}

interface AiChatExporterProps {
	onBack: () => void
}

// ── Constants ──

const SUPPORTED_PLATFORMS = [
	{ key: 'deepseek', name: 'DeepSeek', color: 'text-blue-500' },
	{ key: 'yuanbao', name: '元宝', color: 'text-green-500' },
	{ key: 'chatgpt', name: 'ChatGPT', color: 'text-emerald-500' },
	{ key: 'doubao', name: '豆包', color: 'text-orange-500' },
	{ key: 'gemini', name: 'Gemini', color: 'text-sky-500' },
	{ key: 'grok', name: 'Grok', color: 'text-rose-500' },
	{ key: 'kimi', name: 'Kimi', color: 'text-purple-500' },
] as const

const URL_PATTERNS: Record<string, string[]> = {
	deepseek: ['deepseek.com', 'deepseek.ai'],
	yuanbao: ['yuanbao.tencent.com'],
	chatgpt: ['chatgpt.com'],
	doubao: ['doubao.com'],
	gemini: ['gemini.google.com'],
	grok: ['grok.com'],
	kimi: ['kimi.com', 'moonshot.cn'],
}

const STORAGE_KEY = 'ai-chat-export-history'

const STEP_LABELS: Record<ExportStep, string> = {
	injecting: '注入脚本',
	extracting: '提取对话数据',
	converting: '生成 Markdown',
	downloading: '下载文件',
}

// ── Helpers ──

function detectPlatform(url: string): DetectedPlatform | null {
	for (const [key, patterns] of Object.entries(URL_PATTERNS)) {
		for (const pattern of patterns) {
			if (url.includes(pattern)) {
				const platform = SUPPORTED_PLATFORMS.find((p) => p.key === key)
				return {
					key,
					name: platform?.name ?? key,
					url,
					title: null,
					conversationCount: null,
				}
			}
		}
	}
	return null
}

function formatTimeAgo(timestamp: number): string {
	const diff = Date.now() - timestamp
	const minutes = Math.floor(diff / 60000)
	if (minutes < 1) return '刚刚'
	if (minutes < 60) return `${minutes}分钟前`
	const hours = Math.floor(minutes / 60)
	if (hours < 24) return `${hours}小时前`
	const days = Math.floor(hours / 24)
	if (days < 30) return `${days}天前`
	const months = Math.floor(days / 30)
	return `${months}月前`
}

function formatFullTime(timestamp: number): string {
	const d = new Date(timestamp)
	const pad = (n: number) => String(n).padStart(2, '0')
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// ── Inline export utilities (avoid rolldown bundler bug with result-export.ts) ──

function sanitizeExportFilename(name: string): string {
	return (
		name
			.trim()
			.replace(/[^a-z0-9\u4e00-\u9fff]+/gi, '-')
			.replace(/^-+|-+$/g, '')
			.slice(0, 40) || 'export'
	)
}

function formatTimestamp(): string {
	const now = new Date()
	const pad = (n: number) => String(n).padStart(2, '0')
	return (
		pad(now.getFullYear()) +
		pad(now.getMonth() + 1) +
		pad(now.getDate()) +
		'_' +
		pad(now.getHours()) +
		'-' +
		pad(now.getMinutes()) +
		'-' +
		pad(now.getSeconds())
	)
}

function buildFilename(task: string, ext: string): string {
	const prefix = task ? sanitizeExportFilename(task) : 'export'
	const ts = formatTimestamp()
	return prefix + '-' + ts + '.' + ext
}

function downloadBlobInline(blob: Blob, filename: string) {
	const url = URL.createObjectURL(blob)
	const a = document.createElement('a')
	a.href = url
	a.download = filename
	document.body.appendChild(a)
	a.click()
	document.body.removeChild(a)
	setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ── Markdown to HTML (matches result-export.ts style) ──

function markdownToHtml(md: string): string {
	let html = md.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

	// Table parsing (MUST be before other transforms)
	html = html.replace(
		/^(\|.+\|)\n(\|[-:| ]+\|)\n((?:\|.+\|\n?)*)/gm,
		function (_match: string, headerLine: string, _sepLine: string, bodyLines: string) {
			function parseCells(ln: string): string[] {
				return ln
					.split('|')
					.filter(function (_c, i, arr) {
						return i > 0 && i < arr.length - 1
					})
					.map(function (c: string) {
						return c.trim()
					})
			}
			const headers = parseCells(headerLine)
			const rows = bodyLines.trim().split('\n').map(parseCells)
			const th = headers
				.map(function (h) {
					return '<th>' + h + '</th>'
				})
				.join('')
			const trs = rows
				.map(function (row: string[], ri: number) {
					const cls = ri % 2 === 1 ? ' class="striped"' : ''
					return (
						'<tr' +
						cls +
						'>' +
						row
							.map(function (c) {
								return '<td' + cls + '>' + c + '</td>'
							})
							.join('') +
						'</tr>'
					)
				})
				.join('')
			return (
				'<div class="table-wrap"><table><thead><tr>' +
				th +
				'</tr></thead><tbody>' +
				trs +
				'</tbody></table></div>'
			)
		}
	)

	html = html.replace(/```(\w*)\n([\s\S]*?)```/g, function (_match, lang, code) {
		return '<pre><code class="language-' + lang + '">' + code.trim() + '</code></pre>'
	})

	html = html.replace(/`([^`]+)`/g, '<code>$1</code>')

	html = html.replace(/^#### (.+)$/gm, '<h4>$1</h4>')
	html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>')
	html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>')
	html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>')

	html = html.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
	html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
	html = html.replace(/\*(.+?)\*/g, '<em>$1</em>')

	html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>')

	html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
	html = html.replace(
		/!\[([^\]]*)\]\(([^)]+)\)/g,
		'<img src="$2" alt="$1" style="max-width:100%;border-radius:10px;margin:12px 0;box-shadow:0 4px 16px rgba(0,0,0,0.08);">'
	)

	html = html.replace(/^[-*] (.+)$/gm, '<li>$1</li>')
	html = html.replace(/(<li>.*<\/li>\n?)+/g, function (m) {
		return '<ul>\n' + m + '</ul>'
	})

	html = html.replace(/^\d+\. (.+)$/gm, '<oli>$1</oli>')
	html = html.replace(/(<oli>.*<\/oli>\n?)+/g, function (m) {
		const fixed = m.replace(/<\/?oli>/g, function (tag) {
			return tag === '<oli>' ? '<li>' : '</li>'
		})
		return fixed.replace(/(<li>.*<\/li>\n?)+/, '<ol>\n$&</ol>')
	})

	html = html.replace(/^---+$/gm, '<hr>')

	html = html
		.split('\n\n')
		.map(function (block) {
			const trimmed = block.trim()
			if (!trimmed || trimmed.startsWith('<')) return trimmed
			return '<p>' + trimmed + '</p>'
		})
		.join('\n')

	return html
}

function htmlTemplate(title: string, bodyContent: string): string {
	return (
		'<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n<title>' +
		title +
		'</title>\n<style>\n' +
		'* { margin: 0; padding: 0; box-sizing: border-box; }\n' +
		'body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans SC", sans-serif; line-height: 1.7; color: #1e293b; background: #ffffff; max-width: 900px; margin: 0 auto; padding: 24px 20px 40px; }\n' +
		'.report-header { background: #4f46e5; border-radius: 8px; padding: 28px 32px; margin-bottom: 24px; color: #fff; }\n' +
		'.report-header h1 { font-size: 1.4em; font-weight: 700; margin-bottom: 6px; }\n' +
		'.report-header .meta { font-size: 0.8em; opacity: 0.85; }\n' +
		'.report-header .meta span { background: rgba(255,255,255,0.2); padding: 2px 10px; border-radius: 12px; margin-right: 8px; }\n' +
		'h1 { font-size: 1.3em; margin: 28px 0 14px; border-bottom: 2px solid #3B82F6; padding-bottom: 8px; color: #1a1a2e; }\n' +
		'h2 { font-size: 1.15em; margin: 24px 0 12px; padding: 10px 14px; border-left: 4px solid #22c55e; background: #f0fdf4; color: #166534; }\n' +
		'h3 { font-size: 1.05em; margin: 18px 0 10px; padding: 8px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; color: #334155; }\n' +
		'h4 { font-size: 1em; margin: 14px 0 8px; color: #475569; }\n' +
		'h1:first-child { display: none; }\n' +
		'p { margin: 8px 0; font-size: 0.93em; }\n' +
		'strong { color: #0f172a; font-weight: 700; }\n' +
		'em { color: #6366f1; }\n' +
		'pre { background: #1e293b; border-radius: 8px; padding: 14px 16px; overflow-x: auto; font-size: 0.83em; margin: 12px 0; border: 1px solid #334155; }\n' +
		'code { background: #f1f5f9; padding: 2px 6px; border-radius: 4px; font-size: 0.85em; font-family: Consolas, "Fira Code", monospace; color: #db2777; border: 1px solid #e2e8f0; }\n' +
		'pre code { background: none; padding: 0; border: none; color: #e2e8f0; font-size: 1em; }\n' +
		'.table-wrap { overflow-x: auto; margin: 12px 0; border: 1px solid #e2e8f0; border-radius: 8px; background: #fff; }\n' +
		'table { border-collapse: collapse; width: 100%; font-size: 0.88em; }\n' +
		'th { background: #6366f1; color: #fff; padding: 10px 14px; text-align: left; font-weight: 600; }\n' +
		'td { padding: 8px 14px; border-bottom: 1px solid #f1f5f9; }\n' +
		'tr.striped td, td.striped { background: #f8fafc; }\n' +
		'ul, ol { padding-left: 22px; margin: 8px 0; }\n' +
		'li { margin: 4px 0; font-size: 0.91em; }\n' +
		'blockquote { border-left: 4px solid #818cf8; padding: 10px 16px; margin: 12px 0; background: #f8fafc; color: #64748b; font-style: italic; }\n' +
		'hr { border: none; border-top: 1px solid #e2e8f0; margin: 24px 0; }\n' +
		'a { color: #3b82f6; }\n' +
		'.report-footer { text-align: center; margin-top: 32px; padding-top: 16px; border-top: 1px solid #e2e8f0; color: #94a3b8; font-size: 0.78em; }\n' +
		'@media print { body { margin: 0; padding: 16px; } pre { break-inside: avoid; } }\n' +
		'</style>\n</head>\n<body>\n' +
		'<div class="report-header"><h1>' +
		title +
		'</h1><div class="meta"><span>Page Agent Export</span><span>' +
		new Date().toLocaleString('zh-CN') +
		'</span></div></div>\n' +
		bodyContent +
		'\n<div class="report-footer">Generated by Page Agent &mdash; ' +
		new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }) +
		'</div>\n</body>\n</html>'
	)
}

// ── Downloaders ──

function downloadMarkdown(text: string, task: string) {
	const filename = buildFilename(task, 'md')
	const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
	downloadBlobInline(blob, filename)
}

function downloadHtml(text: string, task: string) {
	const bodyContent = markdownToHtml(text)
	const fullHtml = htmlTemplate(task, bodyContent)
	const filename = buildFilename(task, 'html')
	const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' })
	downloadBlobInline(blob, filename)
}

function downloadJson(data: any, task: string) {
	const filename = buildFilename(task, 'json')
	const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' })
	downloadBlobInline(blob, filename)
}

/**
 * PDF export via Chrome DevTools Protocol Page.printToPDF.
 *
 * html2canvas+jsPDF cannot parse modern CSS (oklch/lch/lab) used by Tailwind v4.
 * CDP Page.printToPDF uses the browser's native rendering engine — no dialog,
 * perfect CSS support, zero dependencies.
 */
async function downloadPdf(text: string, task: string) {
	const bodyContent = markdownToHtml(text)
	const fullHtml = htmlTemplate(task, bodyContent)

	// Render in a hidden tab via CDP → printToPDF
	const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' })
	const blobUrl = URL.createObjectURL(blob)

	try {
		const tab = await chrome.tabs.create({ url: blobUrl, active: false })

		try {
			// Wait for the tab to finish loading
			await new Promise<void>((resolve) => {
				const listener = (_tabId: number, changeInfo: chrome.tabs.TabChangeInfo) => {
					if (_tabId === tab.id && changeInfo.status === 'complete') {
						chrome.tabs.onUpdated.removeListener(listener)
						resolve()
					}
				}
				chrome.tabs.onUpdated.addListener(listener)
				setTimeout(() => {
					chrome.tabs.onUpdated.removeListener(listener)
					resolve()
				}, 8000)
			})

			// Attach debugger and print to PDF (A4, with background)
			const debuggee = { tabId: tab.id! }
			await chrome.debugger.attach(debuggee, '1.3')
			const result = await chrome.debugger.sendCommand(debuggee, 'Page.printToPDF', {
				paperWidth: 8.27, // A4 in inches
				paperHeight: 11.69,
				marginTop: 0.4,
				marginBottom: 0.4,
				marginLeft: 0.4,
				marginRight: 0.4,
				printBackground: true,
			})

			// Decode base64 → Blob → download
			const pdfBytes = Uint8Array.from(atob((result as any).data), (c) => c.charCodeAt(0))
			const pdfBlob = new Blob([pdfBytes], { type: 'application/pdf' })
			const filename = buildFilename(task, 'pdf')
			downloadBlobInline(pdfBlob, filename)
		} finally {
			// Detach debugger and close the background tab
			try {
				await chrome.debugger.detach({ tabId: tab.id! })
			} catch {
				/* already detached */
			}
			chrome.tabs.remove(tab.id!)
		}
	} finally {
		URL.revokeObjectURL(blobUrl)
	}
}

// ── Markdown to Docx (simplified for extension memory limits) ──

function parseInlineFormatting(text: string, mod: any): any[] {
	const { TextRun } = mod
	const runs: any[] = []
	const pattern = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|[^*\n`]+)/g
	let match: RegExpExecArray | null

	while ((match = pattern.exec(text)) !== null) {
		const segment = match[0]
		const options: any = { size: 21 }

		if (segment.startsWith('***') && segment.endsWith('***')) {
			options.bold = true
			options.italics = true
			options.text = segment.slice(3, -3)
		} else if (segment.startsWith('**') && segment.endsWith('**')) {
			options.bold = true
			options.text = segment.slice(2, -2)
		} else if (segment.startsWith('*') && segment.endsWith('*')) {
			options.italics = true
			options.text = segment.slice(1, -1)
		} else if (segment.startsWith('`') && segment.endsWith('`')) {
			options.font = 'Consolas'
			options.size = 18
			options.shading = { fill: 'F3F4F6' }
			options.text = segment.slice(1, -1)
		} else {
			options.text = segment
		}

		runs.push(new TextRun(options))
	}

	return runs.length > 0 ? runs : [new TextRun({ text, size: 21 })]
}

function isTableLine(line: string): boolean {
	return /^\|.+\|$/.test(line.trim()) || /^\|[-:| ]+\|$/.test(line.trim())
}

function parseMarkdownToDocxChildren(md: string, mod: any): any[] {
	const { Paragraph, TextRun, HeadingLevel, convertInchesToTwip } = mod
	const children: any[] = []
	const lines = md.split('\n')
	let i = 0
	let inFence = false
	let fenceLines: string[] = []
	while (i < lines.length) {
		const line = lines[i]

		// Fenced code block
		if (line.startsWith('```')) {
			if (!inFence) {
				inFence = true
				fenceLines = []
				i++
				continue
			} else {
				// End fence
				inFence = false
				children.push(
					new Paragraph({
						children: [
							new TextRun({
								text: fenceLines.join('\n'),
								font: 'Consolas',
								size: 18,
								shading: { fill: 'F3F4F6' },
							}),
						],
						spacing: { before: 80, after: 80 },
					})
				)
				i++
				continue
			}
		}

		if (inFence) {
			fenceLines.push(line)
			i++
			continue
		}

		// Table lines — render as pre-formatted text to avoid heavy Table objects
		if (isTableLine(line)) {
			const tableTextLines: string[] = []
			while (i < lines.length && isTableLine(lines[i])) {
				tableTextLines.push(lines[i])
				i++
			}
			children.push(
				new Paragraph({
					children: [
						new TextRun({
							text: tableTextLines.join('\n'),
							font: 'Consolas',
							size: 18,
							shading: { fill: 'F9FAFB' },
						}),
					],
					spacing: { before: 80, after: 80 },
				})
			)
			continue
		}

		// Blank line
		if (!line.trim()) {
			i++
			continue
		}

		// Headings
		if (line.startsWith('# ')) {
			children.push(
				new Paragraph({
					children: [new TextRun({ text: line.slice(2), bold: true, size: 32 })],
					heading: HeadingLevel.HEADING_1,
					spacing: { before: 280, after: 120 },
				})
			)
			i++
			continue
		}
		if (line.startsWith('## ')) {
			children.push(
				new Paragraph({
					children: [new TextRun({ text: line.slice(3), bold: true, size: 28 })],
					heading: HeadingLevel.HEADING_2,
					spacing: { before: 240, after: 100 },
				})
			)
			i++
			continue
		}
		if (line.startsWith('### ')) {
			children.push(
				new Paragraph({
					children: [new TextRun({ text: line.slice(4), bold: true, size: 24 })],
					heading: HeadingLevel.HEADING_3,
					spacing: { before: 200, after: 100 },
				})
			)
			i++
			continue
		}

		// Horizontal rule
		if (/^---+$/.test(line.trim())) {
			children.push(new Paragraph({ spacing: { before: 160, after: 160 } }))
			i++
			continue
		}

		// Blockquote
		if (line.startsWith('> ')) {
			const qLines: string[] = []
			while (i < lines.length && lines[i].startsWith('> ')) {
				qLines.push(lines[i].slice(2))
				i++
			}
			children.push(
				new Paragraph({
					children: [
						new TextRun({ text: qLines.join(' '), italics: true, color: '666666', size: 21 }),
					],
					indent: { left: convertInchesToTwip(0.4) },
					spacing: { before: 60, after: 60 },
				})
			)
			continue
		}

		// Unordered list
		if (/^[-*] /.test(line)) {
			while (i < lines.length && /^[-*] /.test(lines[i])) {
				const text = lines[i].replace(/^[-*] /, '')
				children.push(
					new Paragraph({
						children: parseInlineFormatting('\u2022 ' + text, mod),
						spacing: { before: 40, after: 40 },
					})
				)
				i++
			}
			continue
		}

		// Ordered list
		if (/^\d+\. /.test(line)) {
			while (i < lines.length && /^\d+\. /.test(lines[i])) {
				const text = lines[i].replace(/^\d+\. /, '')
				children.push(
					new Paragraph({
						children: parseInlineFormatting(text, mod),
						indent: { left: convertInchesToTwip(0.3) },
						spacing: { before: 40, after: 40 },
					})
				)
				i++
			}
			continue
		}

		// Regular paragraph
		children.push(
			new Paragraph({
				children: parseInlineFormatting(line, mod),
				spacing: { before: 60, after: 60 },
			})
		)
		i++
	}

	return children
}

async function downloadDocx(text: string, task: string) {
	const docxMod = await import('docx')
	const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, convertInchesToTwip } =
		docxMod

	const title = task
	const children = parseMarkdownToDocxChildren(text, docxMod)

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
					new Paragraph({
						children: [new TextRun({ text: title, bold: true, size: 36, color: '1a1a1a' })],
						heading: HeadingLevel.TITLE,
						alignment: AlignmentType.CENTER,
						spacing: { after: 300 },
					}),
					new Paragraph({
						children: [
							new TextRun({
								text: 'Exported: ' + new Date().toLocaleString('zh-CN'),
								color: '999999',
								size: 18,
							}),
						],
						alignment: AlignmentType.CENTER,
						spacing: { after: 300 },
					}),
				].concat(children),
			},
		],
	})

	const blob = await Packer.toBlob(doc)
	const filename = buildFilename(task, 'docx')
	downloadBlobInline(blob, filename)
}

// ── Storage helpers ──

async function loadHistory(): Promise<HistoryEntry[]> {
	try {
		const result = await chrome.storage.local.get(STORAGE_KEY)
		return result[STORAGE_KEY] ?? []
	} catch {
		return []
	}
}

async function saveHistoryEntry(entry: HistoryEntry) {
	try {
		const history = await loadHistory()
		const updated = [entry, ...history]
		await chrome.storage.local.set({ [STORAGE_KEY]: updated })
	} catch {
		// Storage may be unavailable
	}
}

async function deleteHistoryEntry(id: string): Promise<HistoryEntry[]> {
	try {
		const history = await loadHistory()
		const updated = history.filter((e) => e.id !== id)
		await chrome.storage.local.set({ [STORAGE_KEY]: updated })
		return updated
	} catch {
		return []
	}
}

async function clearAllHistory(): Promise<HistoryEntry[]> {
	try {
		await chrome.storage.local.set({ [STORAGE_KEY]: [] })
		return []
	} catch {
		return []
	}
}

// ── Component ──

export function AiChatExporter({ onBack }: AiChatExporterProps) {
	const [page, setPage] = useState<ViewPage>('export')

	// Export state
	const [status, setStatus] = useState<ExportStatus>('detecting')
	const [exportProgress, setExportProgress] = useState<ExportProgress | null>(null)
	const [errorMessage, setErrorMessage] = useState<string>('')
	const [platform, setPlatform] = useState<DetectedPlatform | null>(null)
	const [exportResult, setExportResult] = useState<ExportResult | null>(null)
	const [privacyExpanded, setPrivacyExpanded] = useState(false)
	const portRef = useRef<chrome.runtime.Port | null>(null)

	// History state
	const [history, setHistory] = useState<HistoryEntry[]>([])
	const [selectedEntry, setSelectedEntry] = useState<HistoryEntry | null>(null)

	// Last export data (for multi-format export)
	const [lastMarkdown, setLastMarkdown] = useState<string>('')
	const [lastRawData, setLastRawData] = useState<any>(null)
	const [exportingFormat, setExportingFormat] = useState<string>('')
	const [copyToast, setCopyToast] = useState(false)

	// ── Detect current tab platform ──
	const detectTab = useCallback(async () => {
		setStatus('detecting')
		setErrorMessage('')
		setExportResult(null)
		try {
			if (!chrome.tabs) {
				setStatus('unsupported')
				return
			}
			const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
			const url = tabs[0]?.url ?? ''
			const title = tabs[0]?.title ?? null
			if (!url) {
				setStatus('unsupported')
				return
			}
			const detected = detectPlatform(url)
			if (detected) {
				setPlatform({ ...detected, title })
				setStatus('idle')
			} else {
				setPlatform(null)
				setStatus('unsupported')
			}
		} catch {
			setStatus('unsupported')
		}
	}, [])

	// ── Load history ──
	const refreshHistory = useCallback(async () => {
		const h = await loadHistory()
		setHistory(h)
	}, [])

	useEffect(() => {
		refreshHistory()
	}, [refreshHistory])

	// ── Detect on mount + listen for tab activation ──
	useEffect(() => {
		detectTab()

		const handleActivated = () => detectTab()
		if (chrome.tabs?.onActivated) {
			chrome.tabs.onActivated.addListener(handleActivated)
		}
		return () => {
			if (chrome.tabs?.onActivated) {
				chrome.tabs.onActivated.removeListener(handleActivated)
			}
			if (portRef.current) {
				portRef.current.disconnect()
				portRef.current = null
			}
		}
	}, [detectTab])

	// ── Handle export ──
	const handleExport = useCallback(() => {
		if (status === 'exporting') return

		setStatus('exporting')
		setErrorMessage('')
		setExportResult(null)
		setExportProgress({ step: 'injecting', progress: 5, message: '正在注入脚本...' })

		const port = chrome.runtime.connect({ name: 'ai-chat-export' })
		portRef.current = port

		port.onMessage.addListener((msg: any) => {
			if (msg.type === 'export_progress') {
				setExportProgress({ step: msg.step, progress: msg.progress, message: msg.message })
			} else if (msg.type === 'export_result') {
				if (msg.success) {
					const result: ExportResult = {
						filename: msg.filename,
						conversationCount: msg.conversationCount,
						platformName: platform?.name ?? 'Unknown',
						timestamp: Date.now(),
						fileSize: msg.fileSize ?? '未知',
					}
					setExportResult(result)
					setStatus('success')
					setExportProgress(null)

					// Store for multi-format export
					const md = typeof msg.markdown === 'string' ? msg.markdown : ''
					const rd = msg.rawData ?? null
					setLastMarkdown(md)
					setLastRawData(rd)

					// Save to history (with markdown content + raw data)
					const entry: HistoryEntry = {
						id: `exp-${Date.now()}`,
						filename: msg.filename,
						platformName: platform?.name ?? 'Unknown',
						conversationCount: msg.conversationCount,
						timestamp: Date.now(),
						fileSize: msg.fileSize ?? '未知',
						url: platform?.url ?? '',
						markdown: md || undefined,
						rawData: rd || undefined,
					}
					saveHistoryEntry(entry).then(() => refreshHistory())
				} else {
					setErrorMessage(msg.error || '导出失败')
					setStatus('error')
					setExportProgress(null)
				}
				port.disconnect()
				portRef.current = null
			}
		})

		port.onDisconnect.addListener(() => {
			portRef.current = null
		})

		port.postMessage({ action: 'AI_CHAT_EXPORT' })
	}, [status, platform, refreshHistory])

	// ── Delete entry ──
	const handleDeleteEntry = useCallback(
		async (id: string, e: React.MouseEvent) => {
			e.stopPropagation()
			const updated = await deleteHistoryEntry(id)
			setHistory(updated)
			if (selectedEntry?.id === id) {
				setSelectedEntry(null)
			}
		},
		[selectedEntry]
	)

	// ── Clear all history ──
	const handleClearAll = useCallback(async () => {
		if (history.length === 0) return
		const updated = await clearAllHistory()
		setHistory(updated)
		setSelectedEntry(null)
	}, [history.length])

	// ── Multi-format export helpers ──

	/** Get markdown + task label from state or history entry */
	const getExportData = useCallback(
		(entry?: HistoryEntry) => {
			if (entry) {
				return {
					text: entry.markdown || '',
					task: entry.filename.replace('.md', ''),
					rawData: entry.rawData,
				}
			}
			return {
				text: lastMarkdown,
				task: exportResult?.filename?.replace('.md', '') ?? 'ai-chat',
				rawData: lastRawData,
			}
		},
		[lastMarkdown, lastRawData, exportResult]
	)

	const handleExportFormat = useCallback(
		async (
			format: 'markdown' | 'html' | 'pdf' | 'docx' | 'json' | 'copy',
			entry?: HistoryEntry
		) => {
			const { text, task, rawData } = getExportData(entry)
			if (!text) return

			setExportingFormat(format)

			try {
				switch (format) {
					case 'markdown':
						downloadMarkdown(text, task)
						break
					case 'html':
						downloadHtml(text, task)
						break
					case 'pdf':
						await downloadPdf(text, task)
						break
					case 'docx':
						await downloadDocx(text, task)
						break
					case 'json':
						downloadJson(rawData ?? { markdown: text }, task)
						break
					case 'copy':
						await navigator.clipboard.writeText(text)
						setCopyToast(true)
						setTimeout(() => setCopyToast(false), 2000)
						break
				}
			} catch (err: any) {
				console.error(`[AI Chat Export] ${format} export failed:`, err)
			} finally {
				setTimeout(() => setExportingFormat(''), 500)
			}
		},
		[getExportData]
	)

	// ── Platform icon color ──
	const platformColor = useMemo(() => {
		if (!platform) return 'text-muted-foreground'
		return SUPPORTED_PLATFORMS.find((p) => p.key === platform.key)?.color ?? 'text-violet-500'
	}, [platform])

	// ── Format grid config ──
	const FORMAT_GRID: {
		format: 'markdown' | 'html' | 'pdf' | 'docx' | 'json' | 'copy'
		label: string
		ext: string
		desc: string
		icon: React.ElementType
		iconColor: string
		bgColor: string
	}[] = [
		{
			format: 'markdown',
			label: 'Markdown',
			ext: '.md',
			desc: '轻量纯文本',
			icon: FileDown,
			iconColor: 'text-blue-500',
			bgColor: 'bg-blue-500/10 hover:bg-blue-500/20',
		},
		{
			format: 'html',
			label: 'HTML',
			ext: '.html',
			desc: '网页格式',
			icon: Globe,
			iconColor: 'text-orange-500',
			bgColor: 'bg-orange-500/10 hover:bg-orange-500/20',
		},
		{
			format: 'pdf',
			label: 'PDF',
			ext: '.pdf',
			desc: '打印格式',
			icon: FileText,
			iconColor: 'text-red-500',
			bgColor: 'bg-red-500/10 hover:bg-red-500/20',
		},
		{
			format: 'docx',
			label: 'Word',
			ext: '.docx',
			desc: '文档格式',
			icon: FileType2,
			iconColor: 'text-sky-500',
			bgColor: 'bg-sky-500/10 hover:bg-sky-500/20',
		},
		{
			format: 'json',
			label: 'JSON',
			ext: '.json',
			desc: '原始数据',
			icon: FileJson,
			iconColor: 'text-emerald-500',
			bgColor: 'bg-emerald-500/10 hover:bg-emerald-500/20',
		},
		{
			format: 'copy',
			label: '复制',
			ext: '剪贴板',
			desc: '纯文本',
			icon: Copy,
			iconColor: 'text-violet-500',
			bgColor: 'bg-violet-500/10 hover:bg-violet-500/20',
		},
	]

	/** Render a 3-column grid of format export cards */
	const renderFormatButtons = useCallback(
		(entry?: HistoryEntry) => {
			const data = getExportData(entry)
			const hasContent = !!data.text
			return (
				<div className="grid grid-cols-3 gap-2">
					{FORMAT_GRID.map((btn) => {
						const Icon = btn.icon
						const isBusy = exportingFormat === btn.format
						return (
							<button
								key={btn.format}
								disabled={!hasContent || !!exportingFormat}
								onClick={() => handleExportFormat(btn.format, entry)}
								className={cn(
									'flex flex-col items-center gap-1 rounded-xl border border-border/50 p-3',
									'transition-all duration-200 cursor-pointer',
									'disabled:opacity-35 disabled:cursor-not-allowed',
									btn.bgColor,
									hasContent &&
										!exportingFormat &&
										'hover:border-border hover:-translate-y-0.5 hover:shadow-sm'
								)}
							>
								{isBusy ? (
									<Loader2 className={cn('size-6 animate-spin', btn.iconColor)} />
								) : (
									<Icon className={cn('size-6', btn.iconColor)} />
								)}
								<span className="text-xs font-semibold text-foreground">{btn.label}</span>
								<span className="text-[10px] text-muted-foreground leading-none">{btn.ext}</span>
							</button>
						)
					})}
				</div>
			)
		},
		[getExportData, handleExportFormat, exportingFormat]
	)

	// ── Tab navigation ──
	const tabs: { key: ViewPage; label: string }[] = [
		{ key: 'export', label: '导出' },
		{ key: 'history', label: `历史${history.length > 0 ? ` (${history.length})` : ''}` },
	]

	// ── Render: History Detail (overlay) ──
	if (selectedEntry) {
		return (
			<div className="flex flex-col h-screen bg-background">
				{/* Header */}
				<header className="flex items-center gap-2 border-b px-3 py-2 shrink-0">
					<Button
						variant="ghost"
						size="icon-sm"
						onClick={() => setSelectedEntry(null)}
						className="cursor-pointer"
						aria-label="返回列表"
					>
						<ArrowLeft className="size-4" />
					</Button>
					<div className="min-w-0 flex-1">
						<p
							className="text-sm font-medium text-foreground truncate"
							title={selectedEntry.filename}
						>
							{selectedEntry.filename}
						</p>
						<p className="text-[10px] text-muted-foreground">
							{selectedEntry.platformName} · {selectedEntry.conversationCount} 轮 ·{' '}
							{selectedEntry.fileSize} · {formatFullTime(selectedEntry.timestamp)}
						</p>
					</div>
					<Button
						variant="ghost"
						size="icon-sm"
						onClick={(e) => handleDeleteEntry(selectedEntry.id, e)}
						className="cursor-pointer text-destructive hover:bg-destructive/10"
						aria-label="删除此记录"
					>
						<Trash2 className="size-4" />
					</Button>
				</header>

				{/* Content */}
				<main className="flex-1 overflow-y-auto p-4 space-y-4">
					{selectedEntry.markdown ? (
						<>
							{/* Format buttons toolbar */}
							<div className="rounded-xl border border-border/60 bg-card p-3">
								<p className="text-[10px] text-muted-foreground mb-2">导出为：</p>
								{renderFormatButtons(selectedEntry)}
							</div>
							{/* Markdown content */}
							<div className="rounded-xl border border-border/60 bg-card p-4">
								<ResultMarkdown text={selectedEntry.markdown} task={selectedEntry.filename} />
							</div>
						</>
					) : (
						<div className="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground">
							<FileDown className="size-10 opacity-30" />
							<p className="text-sm">该记录未保存 Markdown 内容</p>
							<p className="text-xs">内容已在导出时直接下载，未保留在浏览器中</p>
						</div>
					)}
				</main>
			</div>
		)
	}

	// ── Render: Main (Export or History) ──
	return (
		<div className="flex flex-col h-screen bg-background">
			{/* Header */}
			<header className="flex items-center gap-2 border-b px-3 py-2 shrink-0">
				<Button
					variant="ghost"
					size="icon-sm"
					onClick={onBack}
					disabled={status === 'exporting'}
					className="cursor-pointer"
					aria-label="返回首页"
				>
					<ArrowLeft className="size-4" />
				</Button>
				<span className="text-sm font-medium text-foreground mr-2">AI对话导出</span>

				{/* Tabs */}
				<div className="flex items-center gap-0.5 bg-muted/40 rounded-lg p-0.5 ml-auto">
					{tabs.map((tab) => (
						<button
							key={tab.key}
							onClick={() => setPage(tab.key)}
							className={cn(
								'px-3 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer',
								page === tab.key
									? 'bg-background text-foreground shadow-sm'
									: 'text-muted-foreground hover:text-foreground'
							)}
						>
							{tab.label}
						</button>
					))}
				</div>
			</header>

			{/* ── Export Page ── */}
			{page === 'export' && (
				<main className="flex-1 overflow-y-auto p-4 space-y-4">
					{/* Current Tab Detection */}
					<section className="rounded-xl border border-border/60 bg-card p-4 space-y-3">
						<div className="flex items-center gap-2">
							<Globe className="size-4 text-muted-foreground shrink-0" />
							<span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
								当前标签页
							</span>
						</div>

						{status === 'detecting' && (
							<div className="flex items-center gap-3 py-3">
								<Loader2 className="size-5 text-blue-500 animate-spin shrink-0" />
								<span className="text-sm text-muted-foreground">正在检测当前页面...</span>
							</div>
						)}

						{status === 'unsupported' && (
							<div className="flex flex-col gap-2">
								<div className="flex items-start gap-3 p-3 rounded-lg bg-amber-500/10 border border-amber-500/20">
									<AlertTriangle className="size-5 text-amber-500 shrink-0 mt-0.5" />
									<div>
										<p className="text-sm font-medium text-amber-600 dark:text-amber-400">
											当前页面非支持平台
										</p>
										<p className="text-xs text-amber-500/70 mt-1">
											您可以尝试手动导出，但可能无法正确提取对话内容。
										</p>
									</div>
								</div>
								<Button
									variant="ghost"
									size="sm"
									onClick={detectTab}
									className="self-start text-xs gap-1.5"
								>
									<RefreshCw className="size-3" />
									重新检测
								</Button>
							</div>
						)}

						{(status === 'idle' ||
							status === 'exporting' ||
							status === 'success' ||
							status === 'error') &&
							platform && (
								<div className="flex items-center gap-3 p-3 rounded-lg bg-muted/40">
									<div className="flex items-center justify-center size-10 rounded-lg shrink-0 bg-background border border-border/50">
										<Globe className={cn('size-5', platformColor)} />
									</div>
									<div className="min-w-0">
										<div className="flex items-center gap-2">
											<span
												className={cn(
													'text-xs font-semibold px-1.5 py-0.5 rounded',
													platformColor,
													'bg-background'
												)}
											>
												{platform.name}
											</span>
											<span className="text-[10px] text-muted-foreground">已识别</span>
										</div>
										<p className="text-xs text-muted-foreground mt-1 truncate" title={platform.url}>
											{platform.url}
										</p>
									</div>
									{status === 'idle' && (
										<CheckCircle2 className="size-5 text-green-500 shrink-0 ml-auto" />
									)}
								</div>
							)}
					</section>

					{/* Privacy Badge */}
					<section className="rounded-xl border border-border/60 bg-card overflow-hidden">
						<button
							onClick={() => setPrivacyExpanded(!privacyExpanded)}
							className="w-full flex items-center justify-between p-3 hover:bg-muted/30 transition-colors cursor-pointer"
						>
							<div className="flex items-center gap-2">
								<Shield className="size-4 text-green-500 shrink-0" />
								<span className="text-xs font-medium text-foreground/80">
									隐私保护 · 完全本地处理
								</span>
							</div>
							{privacyExpanded ? (
								<ChevronUp className="size-4 text-muted-foreground" />
							) : (
								<ChevronDown className="size-4 text-muted-foreground" />
							)}
						</button>
						{privacyExpanded && (
							<div className="px-3 pb-3 space-y-2 border-t border-border/30 pt-3">
								{[
									'所有数据在您的浏览器本地处理，不会上传到任何服务器',
									'不保存、不记录、不收集您的对话内容和用户信息',
									'导出文件直接下载到您的本地下载文件夹',
								].map((text, i) => (
									<div key={i} className="flex items-start gap-2">
										<Lock className="size-3.5 text-green-500 shrink-0 mt-0.5" />
										<p className="text-xs text-muted-foreground">{text}</p>
									</div>
								))}
							</div>
						)}
					</section>

					{/* Export Action */}
					<section className="rounded-xl border border-border/60 bg-card p-4 space-y-3">
						{(status === 'idle' || status === 'unsupported') && (
							<Button
								onClick={handleExport}
								className="w-full gap-2 h-11 text-sm font-medium cursor-pointer"
								variant={status === 'unsupported' ? 'outline' : 'default'}
							>
								<FileDown className="size-4" />
								{status === 'unsupported' ? '仍然导出当前页面对话' : '导出当前对话为 Markdown'}
							</Button>
						)}

						{status === 'exporting' && exportProgress && (
							<div className="space-y-3">
								<div className="flex items-center gap-2 text-sm text-muted-foreground">
									<Loader2 className="size-4 text-blue-500 animate-spin shrink-0" />
									<span>{STEP_LABELS[exportProgress.step]}...</span>
								</div>
								<div className="w-full h-1.5 bg-muted rounded-full overflow-hidden">
									<div
										className="h-full bg-blue-500 rounded-full transition-all duration-500 ease-out"
										style={{ width: `${exportProgress.progress}%` }}
									/>
								</div>
								<p className="text-[11px] text-muted-foreground">{exportProgress.message}</p>
							</div>
						)}

						{status === 'success' && exportResult && (
							<div className="space-y-3">
								<div className="flex items-start gap-3 p-3 rounded-lg bg-green-500/10 border border-green-500/20">
									<CheckCircle2 className="size-5 text-green-500 shrink-0 mt-0.5" />
									<div className="min-w-0">
										<p className="text-sm font-medium text-green-600 dark:text-green-400">
											导出成功！
										</p>
										<p
											className="text-xs text-muted-foreground mt-1 truncate"
											title={exportResult.filename}
										>
											{exportResult.filename}
										</p>
										<div className="flex items-center gap-3 mt-2 text-[11px] text-muted-foreground">
											<span>{exportResult.platformName}</span>
											<span>·</span>
											<span>{exportResult.conversationCount} 轮对话</span>
											<span>·</span>
											<span>{exportResult.fileSize}</span>
										</div>
									</div>
								</div>
								<div className="flex gap-2">
									<Button
										variant="outline"
										size="sm"
										onClick={handleExport}
										className="flex-1 text-xs gap-1.5 cursor-pointer"
									>
										<RefreshCw className="size-3" />
										再次导出
									</Button>
								</div>
							</div>
						)}

						{status === 'error' && (
							<div className="space-y-3">
								<div className="flex items-start gap-3 p-3 rounded-lg bg-destructive/10 border border-destructive/20">
									<XCircle className="size-5 text-destructive shrink-0 mt-0.5" />
									<div className="min-w-0">
										<p className="text-sm font-medium text-destructive">导出失败</p>
										<p className="text-xs text-destructive/70 mt-1 break-all">{errorMessage}</p>
									</div>
								</div>
								<div className="flex gap-2">
									<Button
										variant="outline"
										size="sm"
										onClick={handleExport}
										className="flex-1 text-xs gap-1.5 cursor-pointer"
									>
										<RefreshCw className="size-3" /> 重试
									</Button>
									<Button
										variant="ghost"
										size="sm"
										onClick={() => navigator.clipboard.writeText(errorMessage).catch(() => {})}
										className="text-xs gap-1.5 cursor-pointer"
									>
										复制错误信息
									</Button>
								</div>
							</div>
						)}
					</section>

					{/* Multi-format Export — always visible (without markdown, handled by main button) */}
					<section className="rounded-xl border border-border/60 bg-card p-4">
						<p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide mb-3">
							导出为其他格式
						</p>
						<p className="text-[10px] text-muted-foreground mb-3">
							先导出 Markdown 获取对话内容，然后选择其他格式下载
						</p>
						<div className="grid grid-cols-3 gap-2">
							{FORMAT_GRID.filter((b) => b.format !== 'markdown').map((btn) => {
								const data = getExportData()
								const hasContent = !!data.text
								const Icon = btn.icon
								const isBusy = exportingFormat === btn.format
								return (
									<button
										key={btn.format}
										disabled={!hasContent || !!exportingFormat}
										onClick={() => handleExportFormat(btn.format)}
										className={cn(
											'flex flex-col items-center gap-1 rounded-xl border border-border/50 p-3',
											'transition-all duration-200 cursor-pointer',
											'disabled:opacity-35 disabled:cursor-not-allowed',
											btn.bgColor,
											hasContent &&
												!exportingFormat &&
												'hover:border-border hover:-translate-y-0.5 hover:shadow-sm'
										)}
									>
										{isBusy ? (
											<Loader2 className={cn('size-6 animate-spin', btn.iconColor)} />
										) : (
											<Icon className={cn('size-6', btn.iconColor)} />
										)}
										<span className="text-xs font-semibold text-foreground">{btn.label}</span>
										<span className="text-[10px] text-muted-foreground leading-none">
											{btn.ext}
										</span>
									</button>
								)
							})}
						</div>
					</section>

					{/* Supported Platforms */}
					<section className="rounded-xl border border-border/60 bg-card p-4">
						<p className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide mb-3">
							支持的平台
						</p>
						<div className="flex flex-wrap gap-1.5">
							{SUPPORTED_PLATFORMS.map((p) => (
								<span
									key={p.key}
									className={cn(
										'inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-medium',
										'bg-muted/50 border border-border/40',
										platform?.key === p.key &&
											'ring-1 ring-blue-500/30 bg-blue-500/5 border-blue-500/30'
									)}
								>
									<span className={cn('size-1.5 rounded-full', p.color.replace('text-', 'bg-'))} />
									{p.name}
								</span>
							))}
						</div>
					</section>

					{/* Footer hint */}
					<div className="rounded-lg border border-border/40 bg-muted/20 p-3">
						<p className="text-[11px] text-muted-foreground">
							使用方法：打开 DeepSeek、元宝、ChatGPT 等 AI
							平台，进入任意对话，点击上方导出按钮即可保存完整对话为 Markdown 文件。
						</p>
					</div>
				</main>
			)}

			{/* ── History Page ── */}
			{page === 'history' && (
				<main className="flex-1 overflow-y-auto p-4 space-y-4">
					{history.length === 0 ? (
						<div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground">
							<History className="size-12 opacity-20" />
							<p className="text-sm font-medium">暂无导出记录</p>
							<p className="text-xs">导出 AI 对话后，记录将显示在这里</p>
							<Button
								variant="outline"
								size="sm"
								onClick={() => setPage('export')}
								className="mt-2 text-xs gap-1.5 cursor-pointer"
							>
								<FileDown className="size-3" />
								去导出
							</Button>
						</div>
					) : (
						<>
							{/* Toolbar */}
							<div className="flex items-center justify-between">
								<p className="text-xs text-muted-foreground">共 {history.length} 条记录</p>
								<Button
									variant="ghost"
									size="sm"
									onClick={handleClearAll}
									className="text-xs gap-1 text-destructive hover:bg-destructive/10 cursor-pointer h-7"
								>
									<Trash2 className="size-3" />
									清空全部
								</Button>
							</div>

							{/* History list */}
							<div className="space-y-2">
								{history.map((entry) => (
									<button
										key={entry.id}
										onClick={() => setSelectedEntry(entry)}
										className={cn(
											'w-full text-left rounded-xl border border-border/60 bg-card p-3',
											'hover:bg-muted/20 transition-colors cursor-pointer',
											'flex items-center gap-3 group'
										)}
									>
										{/* Platform dot */}
										<div className="flex items-center justify-center size-10 rounded-lg bg-muted/40 shrink-0">
											<FileDown className="size-5 text-violet-500" />
										</div>

										{/* Info */}
										<div className="min-w-0 flex-1">
											<p
												className="text-xs font-medium text-foreground truncate"
												title={entry.filename}
											>
												{entry.filename}
											</p>
											<div className="flex items-center gap-2 mt-1 text-[10px] text-muted-foreground">
												<span>{entry.platformName}</span>
												<span>·</span>
												<span>{entry.conversationCount} 轮对话</span>
												<span>·</span>
												<span>{entry.fileSize}</span>
												{entry.markdown && (
													<>
														<span>·</span>
														<span className="text-green-500">内容已保存</span>
													</>
												)}
											</div>
											<div className="flex items-center gap-1 mt-0.5 text-[9px] text-muted-foreground/60">
												<Clock className="size-2.5" />
												<span>{formatFullTime(entry.timestamp)}</span>
											</div>
										</div>

										{/* Actions */}
										<div className="flex items-center gap-1 shrink-0">
											<div className="flex items-center justify-center size-7 rounded-md bg-muted/30 opacity-0 group-hover:opacity-100 transition-opacity">
												<Eye className="size-3.5 text-muted-foreground" />
											</div>
											<button
												onClick={(e) => handleDeleteEntry(entry.id, e)}
												className="flex items-center justify-center size-7 rounded-md hover:bg-destructive/10 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
												aria-label="删除"
											>
												<Trash2 className="size-3.5 text-destructive/60" />
											</button>
										</div>
									</button>
								))}
							</div>
						</>
					)}
				</main>
			)}

			{/* Copy toast */}
			{copyToast && (
				<div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-50 animate-in fade-in slide-in-from-bottom-2 duration-300">
					<div className="flex items-center gap-2 rounded-lg bg-green-500/90 px-4 py-2 text-white text-xs shadow-lg backdrop-blur">
						<CheckCircle2 className="size-3.5" />
						已复制到剪贴板
					</div>
				</div>
			)}
		</div>
	)
}

export default AiChatExporter
