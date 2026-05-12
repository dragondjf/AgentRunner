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

function downloadBlob(blob: Blob, filename: string): void {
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

function markdownToHtml(md: string): string {
	let html = md.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

	html = html.replace(/```(\w*)\n([\s\S]*?)```/g, function (_match, lang, code) {
		return '<pre><code class="language-' + lang + '">' + code.trim() + '</code></pre>'
	})

	html = html.replace(/`([^`]+)`/g, '<code>$1</code>')

	html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>')
	html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>')
	html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>')

	html = html.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
	html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
	html = html.replace(/\*(.+?)\*/g, '<em>$1</em>')

	html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>')

	html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')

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

const HTML_TEMPLATE = function (title: string, bodyContent: string) {
	return (
		'<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1.0">\n<title>' +
		title +
		'</title>\n<style>\n' +
		'* { margin: 0; padding: 0; box-sizing: border-box; }\n' +
		'body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; line-height: 1.7; color: #1a1a1a; max-width: 800px; margin: 40px auto; padding: 0 20px; }\n' +
		'h1 { font-size: 1.6em; margin: 24px 0 12px; border-bottom: 2px solid #e5e7eb; padding-bottom: 8px; }\n' +
		'h2 { font-size: 1.3em; margin: 20px 0 10px; color: #374151; }\n' +
		'h3 { font-size: 1.1em; margin: 16px 0 8px; color: #4b5563; }\n' +
		'p { margin: 8px 0; }\n' +
		'pre { background: #f3f4f6; border-radius: 6px; padding: 12px 16px; overflow-x: auto; font-size: 0.85em; margin: 12px 0; border: 1px solid #e5e7eb; }\n' +
		'code { background: #f3f4f6; padding: 2px 6px; border-radius: 3px; font-size: 0.9em; font-family: monospace; }\n' +
		'pre code { background: none; padding: 0; }\n' +
		'blockquote { border-left: 3px solid #d1d5db; padding-left: 16px; margin: 12px 0; color: #6b7280; }\n' +
		'table { border-collapse: collapse; width: 100%; margin: 12px 0; font-size: 0.9em; }\n' +
		'th, td { border: 1px solid #d1d5db; padding: 8px 12px; text-align: left; }\n' +
		'th { background: #f9fafb; font-weight: 600; }\n' +
		'ul, ol { padding-left: 24px; margin: 8px 0; }\n' +
		'li { margin: 4px 0; }\n' +
		'hr { border: none; border-top: 1px solid #e5e7eb; margin: 20px 0; }\n' +
		'a { color: #2563eb; text-decoration: none; }\n' +
		'a:hover { text-decoration: underline; }\n' +
		'@media print { body { margin: 0; padding: 20px; } }\n' +
		'</style>\n</head>\n<body>\n' +
		bodyContent +
		'\n</body>\n</html>'
	)
}

export function exportHtml({ text, task }: ExportOptions): void {
	const title = task || 'Page Agent Result'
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

	const title = task || 'Page Agent Result'
	const bodyContent = markdownToHtml(text)
	const fullHtml = HTML_TEMPLATE(title, bodyContent)

	// Create hidden iframe to render HTML (use srcdoc to avoid deprecated document.write)
	const iframe = document.createElement('iframe')
	iframe.style.position = 'fixed'
	iframe.style.left = '-9999px'
	iframe.style.top = '-9999px'
	iframe.style.width = '800px'
	iframe.style.visibility = 'hidden'
	iframe.srcdoc = fullHtml
	document.body.appendChild(iframe)

	const iframeDoc = iframe.contentDocument || iframe.contentWindow!.document

	// Wait for rendering then capture
	await new Promise(function (resolve) {
		setTimeout(resolve, 300)
	})

	const canvas = await html2canvas(iframeDoc.body, {
		scale: 2,
		useCORS: true,
		logging: false,
		windowWidth: 794,
		backgroundColor: '#ffffff',
	})

	// Remove iframe
	document.body.removeChild(iframe)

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

	// Center on page if content fits one page
	const x = (pdfWidth - scaledW) / 2
	pdf.addImage(imgData, 'PNG', x, 0, scaledW, scaledH)

	const filename = buildFilename(task, 'pdf')
	const blob = pdf.output('blob')
	downloadBlob(blob, filename)
}

// ─── Word (.docx) ────────────────────────────────────────

const FENCED_START = '\x60\x60\x60'

function parseMarkdownToDocxChildren(md: string): Paragraph[] {
	const children: Paragraph[] = []
	const lines = md.split('\n')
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
	const title = task || 'Page Agent Result'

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
