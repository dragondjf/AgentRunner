/**
 * Result export utilities — supports Markdown, HTML, PDF, and Word (.docx) formats.
 *
 * All functions are pure (no React dependency) so they can be called from
 * both UI event handlers and non-React contexts.
 */
import {
	AlignmentType,
	BorderStyle,
	Document,
	HeadingLevel,
	type IRunOptions,
	Packer,
	Paragraph,
	Table,
	TableCell,
	TableRow,
	TextRun,
	WidthType,
	convertInchesToTwip,
} from 'docx'

// ─── Types ───────────────────────────────────────────────

export type ExportFormat = 'markdown' | 'html' | 'pdf' | 'docx'

export interface ExportOptions {
	text: string
	task?: string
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

function buildFilename(task: string | undefined, ext: string): string {
	const prefix = task ? 'result-' + sanitizeFilename(task) : 'result'
	const ts = formatTimestamp()
	return prefix + '-' + ts + '.' + ext
}

export function downloadBlob(blob: Blob, filename: string): void {
	const url = URL.createObjectURL(blob)
	const link = document.createElement('a')
	link.href = url
	link.download = filename
	document.body.appendChild(link)
	link.click()
	document.body.removeChild(link)
	URL.revokeObjectURL(url)
}

// ─── Markdown (.md) ───────────────────────────────────────

export function exportMarkdown({ text }: ExportOptions): void {
	const filename = buildFilename(undefined, 'md')
	const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
	downloadBlob(blob, filename)
}

// ─── HTML ────────────────────────────────────────────────

export function markdownToHtml(markdown: string): string {
	let html = markdown.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

	// ── Table parsing (MUST be before other transforms) ──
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
					const tag = 'td'
					const cls = ri % 2 === 1 ? ' class="striped"' : ''
					return (
						'<tr' +
						cls +
						'>' +
						row
							.map(function (c: string) {
								return '<' + tag + cls + '>' + c + '</' + tag + '>'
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

	// Headings: order matters — longer match first (h4 before h3 before h2 before h1)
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

export const HTML_TEMPLATE = function (title: string, bodyContent: string) {
	return (
		'<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n<title>' +
		title +
		'</title>\n<style>\n' +
		'/* ── Reset & Base ── */\n' +
		'* { margin: 0; padding: 0; box-sizing: border-box; }\n' +
		':root { --primary: #6366f1; --primary-light: #818cf8; --bg: #f0f2f5; --card-bg: #ffffff; --text: #1e293b; --text-muted: #64748b; --border: #e2e8f0; --accent-blue: #3b82f6; --accent-green: #10b981; --accent-orange: #f59e0b; --accent-red: #ef4444; --accent-purple: #8b5cf6; }\n' +
		'body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans SC", sans-serif; line-height: 1.7; color: var(--text); background: var(--bg); max-width: 900px; margin: 0 auto; padding: 24px 20px 40px; }\n' +
		'/* ── Header Bar ── */\n' +
		'.report-header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); border-radius: 16px; padding: 32px 36px; margin-bottom: 28px; box-shadow: 0 8px 32px rgba(102,126,234,0.35); color: #fff; position: relative; overflow: hidden; }\n' +
		'.report-header::before { content: ""; position: absolute; top: -50%; right: -10%; width: 200px; height: 200px; background: rgba(255,255,255,0.08); border-radius: 50%; }\n' +
		'.report-header::after { content: ""; position: absolute; bottom: -30%; left: 15%; width: 150px; height: 150px; background: rgba(255,255,255,0.05); border-radius: 50%; }\n' +
		'.report-header h1 { font-size: 1.6em; font-weight: 700; margin-bottom: 8px; letter-spacing: -0.02em; position: relative; z-index: 1; }\n' +
		'.report-header .meta { display: flex; gap: 20px; flex-wrap: wrap; font-size: 0.85em; opacity: 0.9; position: relative; z-index: 1; }\n' +
		'.report-header .meta span { background: rgba(255,255,255,0.18); padding: 3px 12px; border-radius: 20px; backdrop-filter: blur(4px); }\n' +
		'/* ── Section Cards (h2/h3 wrappers) ── */\n' +
		'h2 { font-size: 1.28em; margin: 32px 0 16px !important; padding: 14px 20px; background: linear-gradient(90deg, #f0fdf4, transparent); border-left: 4px solid #22c55e; border-radius: 0 10px 10px 0; color: #166534; font-weight: 700; box-shadow: 0 2px 8px rgba(34,197,94,0.1); }\n' +
		'h2:nth-of-type(2n) { background: linear-gradient(90deg, #eff6ff, transparent); border-left-color: #3b82f6; color: #1d4ed8; }\n' +
		'h2:nth-of-type(3n) { background: linear-gradient(90deg, #fefce8, transparent); border-left-color: #eab308; color: #854d0e; }\n' +
		'h3 { font-size: 1.08em; margin: 20px 0 10px !important; padding: 10px 16px; background: #f8fafc; border-radius: 8px; color: #334155; font-weight: 600; border: 1px solid var(--border); }\n' +
		'h4 { font-size: 1.02em; margin: 18px 0 10px !important; padding: 8px 16px 8px 20px; color: #475569; font-weight: 600; position: relative; }\n' +
		'h4::before { content: ""; position: absolute; left: 4px; top: 50%; transform: translateY(-50%); width: 6px; height: 6px; border-radius: 50%; background: var(--accent-purple); box-shadow: 0 0 6px rgba(139,92,246,0.5); }\n' +
		'h5 { font-size: 0.96em; margin: 14px 0 8px !important; color: #64748b; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }\n' +
		'h6 { font-size: 0.9em; margin: 12px 0 6px !important; color: #94a3b8; font-weight: 500; font-style: italic; }\n' +
		'h1:first-child { display: none; } /* hide raw h1, use header bar instead */\n' +
		'/* ── Paragraphs & Text ── */\n' +
		'p { margin: 10px 0; color: var(--text); font-size: 0.95em; }\n' +
		'strong { color: #0f172a; font-weight: 700; }\n' +
		'em { color: #7c3aed; font-style: normal; background: linear-gradient(90deg, rgba(124,58,237,0.08), transparent); padding: 0 4px; border-radius: 3px; }\n' +
		'/* ── Code Blocks ── */\n' +
		'pre { background: #1e293b; border-radius: 10px; padding: 18px 20px; overflow-x: auto; font-size: 0.87em; margin: 14px 0; border: 1px solid #334155; box-shadow: 0 4px 12px rgba(0,0,0,0.1); position: relative; }\n' +
		'pre::before { content: "CODE"; position: absolute; top: 0; right: 0; background: #475569; color: #94a3b8; font-size: 0.65em; padding: 2px 10px; border-radius: 0 9px 0 8px; letter-spacing: 0.05em; }\n' +
		'code { background: #f1f5f9; padding: 2px 7px; border-radius: 5px; font-size: 0.88em; font-family: "JetBrains Mono", "Fira Code", Consolas, monospace; color: #db2777; border: 1px solid #e2e8f0; }\n' +
		'pre code { background: none; padding: 0; border: none; color: #e2e8f0; font-size: 1em; }\n' +
		'/* ── Tables ── */\n' +
		'.table-wrap { overflow-x: auto; margin: 16px 0; border-radius: 12px; box-shadow: 0 4px 16px rgba(0,0,0,0.06); border: 1px solid var(--border); background: var(--card-bg); }\n' +
		'table { border-collapse: collapse; width: 100%; font-size: 0.9em; }\n' +
		'th { background: linear-gradient(180deg, #6366f1, #4f46e5); color: #fff; padding: 13px 16px; text-align: left; font-weight: 600; white-space: nowrap; letter-spacing: 0.01em; }\n' +
		'th:first-child { border-radius: 11px 0 0 0; }\n' +
		'th:last-child { border-radius: 0 11px 0 0; }\n' +
		'td { padding: 11px 16px; border-bottom: 1px solid #f1f5f9; transition: background 0.15s; }\n' +
		'tr.striped td, td.striped { background: #fafbff; }\n' +
		'tbody tr:hover td { background: #eef2ff; }\n' +
		'tbody tr:last-child td:first-child { border-radius: 0 0 0 11px; }\n' +
		'tbody tr:last-child td:last-child { border-radius: 0 0 11px 0; }\n' +
		'/* ── Lists ── */\n' +
		'ul, ol { padding-left: 22px; margin: 10px 0; }\n' +
		'li { margin: 6px 0; padding-left: 6px; font-size: 0.93em; }\n' +
		'li::marker { color: var(--primary); font-weight: bold; }\n' +
		'/* ── Blockquote ── */\n' +
		'blockquote { border-left: 4px solid var(--primary-light); padding: 14px 20px; margin: 14px 0; background: linear-gradient(90deg, #eef2ff, transparent); border-radius: 0 10px 10px 0; color: var(--text-muted); font-style: italic; }\n' +
		'/* ── Horizontal Rule ── */\n' +
		'hr { border: none; height: 1px; background: linear-gradient(90deg, transparent, var(--border), transparent); margin: 28px 0; }\n' +
		'/* ── Links ── */\n' +
		'a { color: var(--accent-blue); text-decoration: none; border-bottom: 1px solid rgba(59,130,246,0.35); transition: all 0.15s; padding-bottom: 1px; }\n' +
		'a:hover { color: #2563eb; border-bottom-color: #2563eb; }\n' +
		'/* ── Footer ── */\n' +
		'.report-footer { text-align: center; margin-top: 36px; padding-top: 20px; border-top: 1px solid var(--border); color: var(--text-muted); font-size: 0.82em; }\n' +
		'/* ── Print ── */\n' +
		'@media print { body { margin: 0; padding: 20px; background: #fff; } .report-header { box-shadow: none; border: 2px solid #ddd; } .table-wrap { box-shadow: none; break-inside: avoid; } pre { break-inside: avoid; } }\n' +
		'</style>\n</head>\n<body>\n' +
		'<div class="report-header"><h1>' +
		title +
		'</h1><div class="meta"><span>AgentRunner Report</span><span>' +
		new Date().toLocaleString('zh-CN') +
		'</span></div></div>\n' +
		bodyContent +
		'\n<div class="report-footer">Generated by AgentRunner &mdash; ' +
		new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' }) +
		'</div>\n</body>\n</html>'
	)
}

export function exportHtml({ text, task }: ExportOptions): void {
	const title = task || 'AgentRunner Result'
	const bodyContent = markdownToHtml(text)
	const fullHtml = HTML_TEMPLATE(title, bodyContent)
	const filename = buildFilename(task, 'html')
	const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' })
	downloadBlob(blob, filename)
}

// ─── PDF (direct download via html2canvas + jsPDF) ──────

export async function exportPdf({ text, task }: ExportOptions): Promise<void> {
	const { default: html2canvas } = await import('html2canvas')
	const { default: jsPDF } = await import('jspdf')

	const title = task || 'AgentRunner Result'
	const bodyContent = markdownToHtml(text)
	const fullHtml = HTML_TEMPLATE(title, bodyContent)

	// Use Blob URL for reliable rendering — avoids srcdoc timing issues in extensions
	const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' })
	const blobUrl = URL.createObjectURL(blob)

	// Create hidden iframe to render HTML
	const iframe = document.createElement('iframe')
	iframe.style.position = 'fixed'
	iframe.style.left = '-9999px'
	iframe.style.top = '-9999px'
	iframe.style.width = '800px'
	iframe.style.height = 'auto'
	iframe.style.visibility = 'hidden'
	iframe.style.border = 'none'
	document.body.appendChild(iframe)

	try {
		// Wait for iframe to fully load its content
		await new Promise<void>(function (resolve, reject) {
			iframe.onload = function () {
				resolve()
			}
			iframe.onerror = function () {
				reject(new Error('Failed to load iframe'))
			}
			// Safety timeout
			setTimeout(function () {
				resolve()
			}, 2000)
			iframe.src = blobUrl
		})

		// Extra render delay for complex CSS (gradients, shadows)
		await new Promise(function (resolve) {
			setTimeout(resolve, 400)
		})

		const iframeDoc = iframe.contentDocument
		const iframeWin = iframe.contentWindow
		if (!iframeDoc || !iframeWin) {
			throw new Error('Iframe content not available')
		}

		// html2canvas 不支持 oklch() / lch() 等现代 CSS 颜色函数（Tailwind v4）。
		const cssColorFnRe = /\b(oklch|oklab|lch|lab|color-mix)\([^)]*\)/gi

		const canvas = await html2canvas(iframeDoc.body, {
			scale: 2,
			useCORS: true,
			logging: false,
			windowWidth: 794,
			backgroundColor: '#ffffff',
			onclone: (clonedDoc) => {
				// 移除外链样式表，清理内联样式中残留的现代颜色函数
				clonedDoc.querySelectorAll('link[rel="stylesheet"]').forEach((l: any) => l.remove())
				clonedDoc.querySelectorAll('style').forEach((s: any) => {
					s.textContent = s.textContent?.replace(cssColorFnRe, '#888888')
				})
			},
		})

		// Generate PDF from canvas
		const imgData = canvas.toDataURL('image/png')
		const pdf = new jsPDF({
			orientation: canvas.width > canvas.height ? 'landscape' : 'portrait',
			unit: 'mm',
			format: 'a4',
		})

		const pdfWidth = pdf.internal.pageSize.getWidth()
		const pdfHeight = pdf.internal.pageSize.getHeight()
		const imgWidth = canvas.width
		const imgHeight = canvas.height
		const ratio = Math.min(pdfWidth / imgWidth, pdfHeight / imgHeight)
		const scaledW = imgWidth * ratio
		const scaledH = imgHeight * ratio

		const x = (pdfWidth - scaledW) / 2
		pdf.addImage(imgData, 'PNG', x, 0, scaledW, scaledH)

		const filename = buildFilename(task, 'pdf')
		const pdfBlob = pdf.output('blob')
		downloadBlob(pdfBlob, filename)
	} finally {
		// Cleanup
		URL.revokeObjectURL(blobUrl)
		if (iframe.parentNode) {
			iframe.parentNode.removeChild(iframe)
		}
	}
}

// ─── Word (.docx) ────────────────────────────────────────

const FENCED_START = '\x60\x60\x60'

export function parseMarkdownToDocxChildren(markdown: string): Paragraph[] {
	const children: Paragraph[] = []
	const lines = markdown.split('\n')
	let i = 0

	while (i < lines.length) {
		const line = lines[i]

		if (!line.trim()) {
			i++
			continue
		}

		// Headings
		if (line.startsWith('### ')) {
			children.push(
				new Paragraph({
					children: [new TextRun({ text: line.slice(4), bold: true, size: 26 })],
					heading: HeadingLevel.HEADING_3,
					spacing: { before: 240, after: 120 },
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
					spacing: { before: 280, after: 120 },
				})
			)
			i++
			continue
		}
		if (line.startsWith('# ')) {
			children.push(
				new Paragraph({
					children: [new TextRun({ text: line.slice(2), bold: true, size: 32 })],
					heading: HeadingLevel.HEADING_1,
					spacing: { before: 360, after: 160 },
				})
			)
			i++
			continue
		}

		// Fenced code block
		if (line.startsWith(FENCED_START)) {
			const codeLines: string[] = []
			i++
			while (i < lines.length && !lines[i].startsWith(FENCED_START)) {
				codeLines.push(lines[i])
				i++
			} // skip fence end
			i++

			children.push(
				new Paragraph({
					children: [
						new TextRun({
							text: codeLines.join('\n'),
							font: 'Consolas',
							size: 18,
							shading: { fill: 'F3F4F6' },
						}),
					],
					spacing: { before: 120, after: 120 },
				})
			)
			continue
		}

		// Table
		if (line.startsWith('|')) {
			const tableLines: string[] = []
			while (i < lines.length && lines[i].startsWith('|')) {
				tableLines.push(lines[i])
				i++
			}
			const tableDocx = parseTableToDocx(tableLines)
			if (tableDocx) children.push(tableDocx as any as Paragraph)
			continue
		}

		// Horizontal rule
		if (/^---+$/.test(line.trim())) {
			children.push(
				new Paragraph({
					border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CCCCCC' } },
					spacing: { before: 200, after: 200 },
				})
			)
			i++
			continue
		}

		// Blockquote
		if (line.startsWith('> ')) {
			const quoteLines: string[] = []
			while (i < lines.length && lines[i].startsWith('> ')) {
				quoteLines.push(lines[i].slice(2))
				i++
			}
			children.push(
				new Paragraph({
					children: [
						new TextRun({ text: quoteLines.join(' '), italics: true, color: '666666', size: 21 }),
					],
					indent: { left: convertInchesToTwip(0.5), hanging: convertInchesToTwip(0.2) },
					spacing: { before: 100, after: 100 },
				})
			)
			continue
		}

		// Unordered list
		if (/^[-*] /.test(line)) {
			const uItems: string[] = []
			while (i < lines.length && /^[-*] /.test(lines[i])) {
				uItems.push(lines[i].replace(/^[-*] /, '\u2022 '))
				i++
			}
			for (const uItem of uItems) {
				children.push(
					new Paragraph({
						children: parseInlineFormatting(uItem),
						bullet: { level: 0 },
						spacing: { before: 60, after: 60 },
					})
				)
			}
			continue
		}

		// Ordered list
		if (/^\d+\. /.test(line)) {
			const oItems: string[] = []
			while (i < lines.length && /^\d+\. /.test(lines[i])) {
				oItems.push(lines[i].replace(/^\d+\. /, ''))
				i++
			}
			for (const oItem of oItems) {
				children.push(
					new Paragraph({
						children: parseInlineFormatting(oItem),
						spacing: { before: 60, after: 60 },
					})
				)
			}
			continue
		}

		// Regular paragraph
		const paraLines: string[] = []
		while (
			i < lines.length &&
			lines[i].trim() &&
			!lines[i].startsWith('#') &&
			!lines[i].startsWith(FENCED_START) &&
			!lines[i].startsWith('|') &&
			!/^---+$/.test(lines[i].trim()) &&
			!lines[i].startsWith('> ') &&
			!/^[-*] /.test(lines[i]) &&
			!/^\d+\. /.test(lines[i])
		) {
			paraLines.push(lines[i])
			i++
		}

		children.push(
			new Paragraph({
				children: parseInlineFormatting(paraLines.join(' ')),
				spacing: { before: 80, after: 80 },
			})
		)
	}

	return children
}

function parseInlineFormatting(text: string): TextRun[] {
	const runs: TextRun[] = []
	const pattern = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|[^*\n`]+)/g
	let match: RegExpExecArray | null

	while ((match = pattern.exec(text)) !== null) {
		const segment = match[0]
		const options: IRunOptions = { size: 21 }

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

	return runs
}

function parseTableToDocx(tableLines: string[]): Table | null {
	if (tableLines.length < 2) return null

	function parseRow(ln: string): string[] {
		return ln
			.split('|')
			.filter(function (_cell, idx, arr) {
				return idx > 0 && idx < arr.length - 1
			})
			.map(function (c) {
				return c.trim()
			})
	}

	const headerCells = parseRow(tableLines[0])
	const dataRows = tableLines.slice(2).map(parseRow)

	const colCount = headerCells.length
	if (colCount === 0) return null

	const colWidth = convertInchesToTwip(6.5 / colCount)

	const headerRow = new TableRow({
		tableHeader: true,
		children: headerCells.map(function (cell) {
			return new TableCell({
				width: { size: colWidth, type: WidthType.DXA },
				children: [
					new Paragraph({
						children: [new TextRun({ text: cell, bold: true, size: 20 })],
						spacing: { before: 60, after: 60 },
					}),
				],
				shading: { fill: 'F9FAFB' },
			})
		}),
	})

	const rows = dataRows.map(function (cells) {
		return new TableRow({
			children: cells.map(function (cell) {
				return new TableCell({
					width: { size: colWidth, type: WidthType.DXA },
					children: [
						new Paragraph({
							children: [new TextRun({ text: cell, size: 20 })],
							spacing: { before: 40, after: 40 },
						}),
					],
				})
			}),
		})
	})

	return new Table({
		width: { size: 100, type: WidthType.PERCENTAGE },
		rows: [headerRow].concat(rows),
	})
}

export async function exportDocx({ text, task }: ExportOptions): Promise<void> {
	const title = task || 'AgentRunner Result'

	const children = parseMarkdownToDocxChildren(text)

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
						spacing: { after: 400 },
						border: { bottom: { color: '3B82F6', space: 1, style: BorderStyle.SINGLE, size: 12 } },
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
						spacing: { after: 400 },
					}),
				].concat(children),
			},
		],
	})

	const blob = await docxToBlob(doc)
	const filename = buildFilename(task, 'docx')
	downloadBlob(blob, filename)
}

async function docxToBlob(doc: Document): Promise<Blob> {
	return Packer.toBlob(doc)
}

// ─── Unified entry point ──────────────────────────────────

export const EXPORT_FORMATS: { format: ExportFormat; label: string; icon: string }[] = [
	{ format: 'markdown', label: 'Markdown (.md)', icon: '\u{1F4DD}' },
	{ format: 'html', label: 'HTML (.html)', icon: '\u{1F310}' },
	{ format: 'pdf', label: 'PDF (.pdf)', icon: '\u{1F4C4}' },
	{ format: 'docx', label: 'Word (.docx)', icon: '\u{1F4D1}' },
]

export async function exportResult(format: ExportFormat, options: ExportOptions): Promise<void> {
	switch (format) {
		case 'markdown':
			exportMarkdown(options)
			break
		case 'html':
			exportHtml(options)
			break
		case 'pdf':
			await exportPdf(options)
			break
		case 'docx':
			await exportDocx(options)
			break
		default:
			throw new Error('Unsupported format: ' + format)
	}
}
