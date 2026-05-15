/**
 * TemplateList — homepage template card grid.
 * Shows enabled templates as clickable cards; clicking one triggers `onSelect`.
 */
import { Layers, ListOrdered, MousePointerClick, Sparkles, Table2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import type { TemplateItem } from '@/lib/db'
import { listEnabledTemplates } from '@/lib/db'

const ICON_MAP: Record<string, React.ReactNode> = {
	基础表格提取: <Table2 className="size-4" />,
	指定字段抓取: <MousePointerClick className="size-4" />,
	'清单/列表转表格': <ListOrdered className="size-4" />,
	多页批量汇总: <Layers className="size-4" />,
	提取后清洗标准化: <Sparkles className="size-4" />,
}

const DEFAULT_ICON = <Sparkles className="size-4" />

interface TemplateListProps {
	onSelect: (content: string) => void
	disabled?: boolean
}

export function TemplateList({ onSelect, disabled }: TemplateListProps) {
	const [templates, setTemplates] = useState<TemplateItem[]>([])

	useEffect(() => {
		listEnabledTemplates().then(setTemplates).catch(console.error)
	}, [])

	if (templates.length === 0) return null

	return (
		<div className="grid grid-cols-2 gap-2 w-full max-w-sm">
			{templates.map((tpl) => (
				<button
					key={tpl.id}
					type="button"
					onClick={() => !disabled && onSelect(tpl.content)}
					disabled={disabled}
					className="flex items-center gap-2 px-3 py-2.5 rounded-lg border bg-background/80 hover:bg-accent/60 hover:border-primary/30 text-left transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
					title={tpl.content}
				>
					<span className="shrink-0 text-muted-foreground">
						{ICON_MAP[tpl.title] ?? DEFAULT_ICON}
					</span>
					<span className="text-xs font-medium truncate">{tpl.title}</span>
				</button>
			))}
		</div>
	)
}
