/**
 * TemplateEditorDialog — modal dialog for adding or editing a template.
 */
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'

export interface TemplateEditorData {
	title: string
	content: string
}

interface TemplateEditorDialogProps {
	open: boolean
	initial?: TemplateEditorData | null // null = add mode, object = edit mode
	onSave: (data: TemplateEditorData) => void
	onClose: () => void
}

export function TemplateEditorDialog({
	open,
	initial,
	onSave,
	onClose,
}: TemplateEditorDialogProps) {
	const [title, setTitle] = useState('')
	const [content, setContent] = useState('')
	const inputRef = useRef<HTMLInputElement>(null)

	useEffect(() => {
		if (open) {
			setTitle(initial?.title ?? '')
			setContent(initial?.content ?? '')
			// Auto-focus title input after mount
			requestAnimationFrame(() => inputRef.current?.focus())
		}
	}, [open, initial])

	function handleSave() {
		const trimmedTitle = title.trim()
		const trimmedContent = content.trim()
		if (!trimmedTitle || !trimmedContent) return
		onSave({ title: trimmedTitle, content: trimmedContent })
	}

	function handleKeyDown(e: React.KeyboardEvent) {
		if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
			e.preventDefault()
			handleSave()
		}
	}

	if (!open) return null

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center p-4">
			{/* Backdrop */}
			<div className="absolute inset-0 bg-black/40" onClick={onClose} />
			{/* Dialog */}
			<div className="relative w-full max-w-md rounded-lg border bg-background p-4 shadow-lg space-y-3">
				{/* Header */}
				<div className="flex items-center justify-between">
					<h3 className="text-sm font-semibold">{initial ? '编辑模板' : '添加模板'}</h3>
					<button
						type="button"
						onClick={onClose}
						className="cursor-pointer rounded-sm p-1 hover:bg-muted transition-colors"
					>
						<X className="size-4" />
					</button>
				</div>

				{/* Title */}
				<div className="space-y-1">
					<label htmlFor="tpl-title" className="text-[11px] font-medium text-muted-foreground">
						标题
					</label>
					<input
						ref={inputRef}
						id="tpl-title"
						type="text"
						value={title}
						onChange={(e) => setTitle(e.target.value)}
						onKeyDown={handleKeyDown}
						placeholder="如：价格对比分析"
						maxLength={40}
						className="w-full h-8 px-2.5 rounded border bg-background text-xs outline-none focus:border-ring focus:ring-1 focus:ring-ring/20"
					/>
				</div>

				{/* Content */}
				<div className="space-y-1">
					<label htmlFor="tpl-content" className="text-[11px] font-medium text-muted-foreground">
						提示词内容
					</label>
					<textarea
						id="tpl-content"
						value={content}
						onChange={(e) => setContent(e.target.value)}
						placeholder="描述你希望 AI 执行的任务..."
						rows={4}
						maxLength={500}
						className="w-full px-2.5 py-2 rounded border bg-background text-xs resize-none outline-none focus:border-ring focus:ring-1 focus:ring-ring/20"
					/>
					<div className="text-right text-[10px] text-muted-foreground">{content.length}/500</div>
				</div>

				{/* Actions */}
				<div className="flex justify-end gap-2 pt-1">
					<Button variant="ghost" size="sm" onClick={onClose}>
						取消
					</Button>
					<Button size="sm" onClick={handleSave} disabled={!title.trim() || !content.trim()}>
						{initial ? '保存' : '添加'}
					</Button>
				</div>
			</div>
		</div>
	)
}
