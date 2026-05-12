import { useMemo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

import { DataTableView } from '../components/DataTableView'
import type { DataTable } from './csv-export'
import { parseMarkdownTableBlock } from './data-parser'

// ─── Types ───────────────────────────────────────────────

type ContentPart = { type: 'text'; content: string } | { type: 'table'; data: DataTable }

interface ResultMarkdownProps {
	text: string
	task?: string
}

// ─── Table extraction regex (same as data-parser Strategy 2) ──

/** Matches a complete markdown table block: header + separator + rows */
const TABLE_BLOCK_REGEX = /^\|.+\|[\r\n]+\|[-:\s|]+\|[\r\n]+((?:\|.+\|[\r\n]*)+)/gm

// ─── Core: split text into text fragments and table fragments ──

/**
 * Splits raw markdown text into alternating text/table fragments.
 * Table blocks are extracted via parseMarkdownTableBlock() so that
 * every table renders as a full <DataTableView> component.
 */
function splitContent(text: string): ContentPart[] {
	const parts: ContentPart[] = []
	let lastIndex = 0
	let match: RegExpExecArray | null

	// Reset regex state for safety
	TABLE_BLOCK_REGEX.lastIndex = 0

	while ((match = TABLE_BLOCK_REGEX.exec(text)) !== null) {
		// Push preceding text (if any)
		if (match.index > lastIndex) {
			const before = text.slice(lastIndex, match.index).trimEnd()
			if (before) parts.push({ type: 'text', content: before })
		}

		// Parse table block into structured data
		const parsed = parseMarkdownTableBlock(match[0])
		if (parsed.success && parsed.data) {
			parts.push({ type: 'table', data: parsed.data })
		} else {
			// If parsing failed, treat as plain text
			parts.push({ type: 'text', content: match[0] })
		}

		lastIndex = match.index + match[0].length
	}

	// Push remaining text after last table
	if (lastIndex < text.length) {
		const remaining = text.slice(lastIndex).trimStart()
		if (remaining) parts.push({ type: 'text', content: remaining })
	}

	// If no tables found at all, return entire text as single fragment
	if (parts.length === 0) {
		return [{ type: 'text', content: text }]
	}

	return parts
}

// ─── Component ────────────────────────────────────────────

/**
 * Renders agent result text with full Markdown support.
 *
 * - **Text fragments**: rendered by ReactMarkdown (bold, lists, code, links …)
 * - **Table fragments**: rendered as <DataTableView> (sortable, exportable)
 */
export function ResultMarkdown({ text, task }: ResultMarkdownProps) {
	const parts = useMemo(() => splitContent(text), [text])

	return (
		<div className="result-markdown text-[12px] text-foreground pl-5">
			{parts.map((part, i) => {
				if (part.type === 'table') {
					return <DataTableView key={`t-${i}`} data={part.data} task={task} />
				}
				return (
					<ReactMarkdown
						key={`m-${i}`}
						remarkPlugins={[remarkGfm]}
						components={{
							// Style overrides to match existing card look
							table: ({ children }) => (
								<div className="my-2 overflow-x-auto">
									<table className="min-w-full border-collapse text-[11px] border border-border/40 rounded">
										{children}
									</table>
								</div>
							),
							th: ({ children }) => (
								<th className="px-2 py-1 text-left font-semibold text-foreground/80 whitespace-nowrap bg-muted/50 border-b border-border/30">
									{children}
								</th>
							),
							td: ({ children }) => (
								<td className="px-2 py-1 max-w-[250px] align-top border-b border-border/10 last:border-b-0">
									<span
										className="block truncate"
										title={typeof children === 'string' ? children : undefined}
									>
										{children}
									</span>
								</td>
							),
							p: ({ children }) => <p className="my-1.5 leading-relaxed">{children}</p>,
							ul: ({ children }) => <ul className="my-1 pl-4 list-disc space-y-0.5">{children}</ul>,
							ol: ({ children }) => (
								<ol className="my-1 pl-4 list-decimal space-y-0.5">{children}</ol>
							),
							code: ({ inline, children, className }) => {
								if (inline) {
									return (
										<code className="px-1 py-0.5 rounded bg-muted text-[11px] font-mono text-foreground/90">
											{children}
										</code>
									)
								}
								return (
									<pre
										className={`my-2 p-2 rounded-md bg-muted overflow-x-auto text-[11px] ${className ?? ''}`}
									>
										<code>{children}</code>
									</pre>
								)
							},
							blockquote: ({ children }) => (
								<blockquote className="border-l-2 border-border pl-3 my-2 text-foreground/70 italic">
									{children}
								</blockquote>
							),
							a: ({ href, children }) => (
								<a
									href={href}
									target="_blank"
									rel="noopener noreferrer"
									className="text-blue-500 underline hover:text-blue-600"
									onClick={(e) => e.stopPropagation()}
								>
									{children}
								</a>
							),
							h1: ({ children }) => <h1 className="text-sm font-bold mt-3 mb-1">{children}</h1>,
							h2: ({ children }) => (
								<h2 className="text-xs font-semibold mt-2.5 mb-1">{children}</h2>
							),
							h3: ({ children }) => <h3 className="text-xs font-medium mt-2 mb-0.5">{children}</h3>,
						}}
					>
						{part.content}
					</ReactMarkdown>
				)
			})}
		</div>
	)
}
