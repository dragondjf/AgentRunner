/**
 * TemplateManager — full-page template management with CRUD, reorder, import/export.
 */
import { ChevronDown, ChevronUp, FileDown, FilePlus, Pencil, Trash2, Upload } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'

import type { TemplateItem } from '../lib/db'
import {
	createTemplate,
	deleteTemplate,
	getDB,
	listTemplates,
	reorderTemplate,
	updateTemplate,
} from '../lib/db'
import { exportTemplates, parseImportTemplates } from '../lib/template-io'
import { type TemplateEditorData, TemplateEditorDialog } from './TemplateEditorDialog'

interface TemplateManagerProps {
	onBack: () => void
}

export function TemplateManager({ onBack }: TemplateManagerProps) {
	const [templates, setTemplates] = useState<TemplateItem[]>([])
	const [editorOpen, setEditorOpen] = useState(false)
	const [editingTemplate, setEditingTemplate] = useState<TemplateItem | null>(null)
	const fileInputRef = useRef<HTMLInputElement>(null)
	const [importResult, setImportResult] = useState<{
		imported: number
		skipped: number
		errors: string[]
	} | null>(null)

	function load() {
		listTemplates().then(setTemplates).catch(console.error)
	}

	useEffect(() => {
		load()
	}, [])

	const handleAdd = useCallback(async (data: TemplateEditorData) => {
		await createTemplate(data)
		setEditorOpen(false)
		load()
	}, [])

	const handleEdit = useCallback(
		async (data: TemplateEditorData) => {
			if (!editingTemplate) return
			await updateTemplate(editingTemplate.id, data)
			setEditorOpen(false)
			setEditingTemplate(null)
			load()
		},
		[editingTemplate]
	)

	const handleDelete = useCallback(async (id: string) => {
		const ok = await deleteTemplate(id)
		if (!ok) alert('内置模板不可删除')
		else load()
	}, [])

	const handleReorder = useCallback(async (id: string, direction: 'up' | 'down') => {
		const result = await reorderTemplate(id, direction)
		if (result) setTemplates(result)
	}, [])

	const handleExport = useCallback(() => {
		exportTemplates(templates)
	}, [templates])

	const handleImportFile = useCallback(async () => {
		const input = fileInputRef.current
		if (!input || !input.files?.length) return

		try {
			const text = await input.files[0].text()
			const result = await parseImportTemplates(text, templates)

			if (result.imported.length > 0) {
				const db = await getDB()
				for (const tpl of result.imported) {
					await db.put('templates', tpl)
				}
			}

			setImportResult({
				imported: result.imported.length,
				skipped: result.skipped,
				errors: result.errors,
			})
			if (result.errors.length > 0) console.warn('[Import] errors:', result.errors)
			load()

			// Reset file input
			input.value = ''
		} catch (err) {
			console.error('[Import] failed:', err)
			setImportResult({ imported: 0, skipped: 0, errors: ['文件读取失败'] })
		}
	}, [templates])

	const openAddDialog = () => {
		setEditingTemplate(null)
		setEditorOpen(true)
	}

	const openEditDialog = (tpl: TemplateItem) => {
		setEditingTemplate(tpl)
		setEditorOpen(true)
	}

	return (
		<div className="flex flex-col h-screen bg-background">
			{/* Header */}
			<header className="flex items-center justify-between border-b px-3 py-2 shrink-0">
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={onBack}
						className="cursor-pointer text-xs text-muted-foreground hover:text-foreground transition-colors"
					>
						← 返回
					</button>
					<span className="text-sm font-semibold">模板管理</span>
				</div>
				<div className="flex items-center gap-1">
					<Button variant="ghost" size="icon-sm" onClick={handleExport} title="导出模板">
						<FileDown className="size-3.5" />
					</Button>
					<label
						className="cursor-pointer p-1 hover:bg-muted rounded-sm transition-colors inline-flex"
						title="导入模板"
					>
						<Upload className="size-3.5" />
						<input
							ref={fileInputRef}
							type="file"
							accept=".json,application/json"
							className="hidden"
							onChange={handleImportFile}
						/>
					</label>
					<Button variant="ghost" size="sm" onClick={openAddDialog}>
						<FilePlus className="size-3.5" />
						<span className="ml-0.5">添加</span>
					</Button>
				</div>
			</header>

			{/* Import result banner */}
			{importResult && (
				<div className="mx-3 mt-2 p-2 rounded bg-blue-500/10 border border-blue-500/20 text-[11px] text-blue-600 dark:text-blue-400 space-y-0.5">
					<div>
						成功导入 {importResult.imported} 个，跳过重复 {importResult.skipped} 个
					</div>
					{importResult.errors.length > 0 &&
						importResult.errors.map((e, i) => <div key={i}>{e}</div>)}
					<button
						type="button"
						onClick={() => setImportResult(null)}
						className="mt-1 underline opacity-70 hover:opacity-100 cursor-pointer"
					>
						关闭
					</button>
				</div>
			)}

			{/* List */}
			<main className="flex-1 overflow-y-auto p-3 space-y-1.5">
				{templates.map((tpl) => (
					<div
						key={tpl.id}
						className={`group flex items-start gap-2 rounded-lg border p-2.5 transition-colors ${
							tpl.isEnabled ? '' : 'opacity-50'
						}`}
					>
						{/* Reorder controls */}
						<div className="flex flex-col gap-0.5 pt-0.5 shrink-0">
							<button
								type="button"
								onClick={() => handleReorder(tpl.id, 'up')}
								className="cursor-pointer p-0.5 text-muted-foreground hover:text-foreground transition-colors"
								title="上移"
							>
								<ChevronUp className="size-3" />
							</button>
							<button
								type="button"
								onClick={() => handleReorder(tpl.id, 'down')}
								className="cursor-pointer p-0.5 text-muted-foreground hover:text-foreground transition-colors"
								title="下移"
							>
								<ChevronDown className="size-3" />
							</button>
						</div>

						{/* Content */}
						<div className="flex-1 min-w-0">
							<div className="flex items-center gap-1.5">
								<span className="text-xs font-medium truncate">{tpl.title}</span>
								{tpl.isBuiltin && (
									<span className="shrink-0 text-[9px] px-1 py-px rounded bg-muted text-muted-foreground">
										内置
									</span>
								)}
							</div>
							<p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">{tpl.content}</p>
						</div>

						{/* Action buttons */}
						<div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
							<button
								type="button"
								onClick={() => updateTemplate(tpl.id, { isEnabled: !tpl.isEnabled }).then(load)}
								className={`cursor-pointer p-1 rounded-sm transition-colors ${
									tpl.isEnabled
										? 'hover:bg-accent text-green-500'
										: 'hover:bg-accent text-muted-foreground'
								}`}
								title={tpl.isEnabled ? '禁用' : '启用'}
							>
								<span className="text-[10px] font-bold leading-none block w-3 h-3 text-center">
									{tpl.isEnabled ? '●' : '○'}
								</span>
							</button>
							<button
								type="button"
								onClick={() => openEditDialog(tpl)}
								className="cursor-pointer p-1 rounded-sm hover:bg-accent transition-colors"
								title="编辑"
							>
								<Pencil className="size-3" />
							</button>
							<button
								type="button"
								onClick={() => handleDelete(tpl.id)}
								className={`cursor-pointer p-1 rounded-sm hover:bg-destructive/10 transition-colors ${
									tpl.isBuiltin ? 'opacity-30 cursor-not-allowed' : ''
								}`}
								title={tpl.isBuiltin ? '内置模板不可删除' : '删除'}
							>
								<Trash2 className="size-3" />
							</button>
						</div>
					</div>
				))}

				{templates.length === 0 && (
					<div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
						暂无模板
					</div>
				)}
			</main>

			{/* Editor dialog */}
			<TemplateEditorDialog
				open={editorOpen}
				initial={
					editingTemplate
						? { title: editingTemplate.title, content: editingTemplate.content }
						: null
				}
				onSave={editingTemplate ? handleEdit : handleAdd}
				onClose={() => {
					setEditorOpen(false)
					setEditingTemplate(null)
				}}
			/>
		</div>
	)
}
