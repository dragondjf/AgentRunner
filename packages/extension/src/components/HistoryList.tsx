import {
	ArrowDownToLine,
	ArrowLeft,
	CheckCircle,
	Download,
	History,
	MessageSquare,
	RotateCcw,
	Trash2,
	XCircle,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { SessionExportButton } from '@/components/SessionExportButton'
import { Button } from '@/components/ui/button'
import {
	type ConversationRecord,
	clearConversations,
	deleteConversation,
	listConversations,
} from '@/lib/db'
import { downloadHistoryExport } from '@/lib/history-export'
import { fromConversation } from '@/lib/session-export'

function timeAgo(ts: number): string {
	const seconds = Math.floor((Date.now() - ts) / 1000)
	if (seconds < 60) return '刚刚'
	const minutes = Math.floor(seconds / 60)
	if (minutes < 60) return `${minutes}分钟前`
	const hours = Math.floor(minutes / 60)
	if (hours < 24) return `${hours}小时前`
	const days = Math.floor(hours / 24)
	return `${days}天前`
}

export function HistoryList({
	onSelect,
	onBack,
	onRerun,
}: {
	onSelect: (id: string) => void
	onBack: () => void
	onRerun: (task: string) => void
}) {
	const [conversations, setConversations] = useState<ConversationRecord[]>([])
	const [loading, setLoading] = useState(true)

	const load = useCallback(async () => {
		try {
			setConversations(await listConversations())
		} catch (err) {
			console.error('[HistoryList] Failed to load conversations:', err)
		} finally {
			setLoading(false)
		}
	}, [])

	useEffect(() => {
		load()
	}, [load])

	const handleDelete = async (e: React.MouseEvent, id: string) => {
		e.stopPropagation()
		await deleteConversation(id)
		setConversations((prev) => prev.filter((c) => c.id !== id))
	}

	return (
		<div className="flex flex-col h-screen bg-background">
			{/* Header */}
			<header className="flex items-center gap-2 border-b px-3 py-2">
				<Button
					variant="ghost"
					size="icon-sm"
					onClick={onBack}
					className="cursor-pointer"
					aria-label="返回"
					title="返回"
				>
					<ArrowLeft className="size-3.5" />
				</Button>
				<span className="text-sm font-medium flex-1">历史对话</span>
				{conversations.length > 0 && (
					<Button
						variant="ghost"
						size="sm"
						onClick={async () => {
							await clearConversations()
							setConversations([])
						}}
						className="text-[10px] text-muted-foreground hover:text-destructive cursor-pointer h-6 px-2"
					>
						<Trash2 className="size-3 mr-1" />
						清空全部
					</Button>
				)}
			</header>

			{/* List */}
			<div className="flex-1 overflow-y-auto">
				{loading && (
					<div className="flex flex-col" aria-label="正在加载历史记录" aria-busy="true">
						{[...Array(4)].map((_, i) => (
							<div key={i} className="flex items-start gap-2 px-3 py-2.5 border-b">
								<div className="size-3.5 mt-0.5 rounded-full bg-muted animate-pulse shrink-0" />
								<div className="flex-1 space-y-1.5">
									<div className="h-2.5 bg-muted animate-pulse rounded w-3/4" />
									<div className="h-2 bg-muted animate-pulse rounded w-1/3" />
								</div>
							</div>
						))}
					</div>
				)}

				{!loading && conversations.length === 0 && (
					<div className="flex flex-col items-center justify-center h-40 gap-2 text-muted-foreground">
						<History className="size-8 opacity-30" />
						<p className="text-xs">暂无历史对话</p>
					</div>
				)}

				{conversations.map((conv) => {
					// Determine overall success status from turns
					const lastTurn = conv.turns[conv.turns.length - 1]
					const isSuccess = lastTurn?.success ?? true

					return (
						<div
							key={conv.id}
							role="button"
							tabIndex={0}
							onClick={() => onSelect(conv.id)}
							className="w-full text-left px-3 py-2.5 border-b hover:bg-muted/50 transition-colors cursor-pointer flex items-start gap-2 group"
						>
							{/* Status icon */}
							{isSuccess ? (
								<CheckCircle className="size-3.5 text-green-500 shrink-0 mt-0.5" />
							) : (
								<XCircle className="size-3.5 text-destructive shrink-0 mt-0.5" />
							)}

							{/* Content */}
							<div className="flex-1 min-w-0">
								<p className="text-xs font-medium truncate">{conv.title}</p>
								<div className="flex items-center mt-0.5">
									<p className="text-[10px] text-muted-foreground flex items-center gap-1">
										<MessageSquare className="size-2.5" />
										{conv.turns.length} 轮
									</p>
									<span className="text-[10px] text-muted-foreground/50 mx-1">·</span>
									<p className="text-[10px] text-muted-foreground">{timeAgo(conv.lastActiveAt)}</p>

									{/* Preview of latest turn */}
									{lastTurn && (
										<p className="text-[10px] text-muted-foreground/60 mt-0.5 line-clamp-1">
											最近：{lastTurn.task}
										</p>
									)}

									<div className="flex items-center gap-0.5 ml-auto opacity-0 group-hover:opacity-100 transition-opacity">
										<button
											type="button"
											onClick={(e) => {
												e.stopPropagation()
												if (lastTurn) onRerun(lastTurn.task)
											}}
											className="p-0.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
											title="重新运行最新一轮"
											aria-label={`重新运行`}
										>
											<RotateCcw className="size-3" />
										</button>
										<SessionExportButton
											data={fromConversation(conv)}
											trigger={<Download className="size-3" />}
											triggerClassName="p-0.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
											align="left"
										/>
										<button
											type="button"
											onClick={(e) => handleDelete(e, conv.id)}
											className="p-0.5 text-muted-foreground hover:text-destructive transition-colors cursor-pointer"
											title="删除此对话"
											aria-label={`删除对话：${conv.title}`}
										>
											<Trash2 className="size-3" />
										</button>
									</div>
								</div>
							</div>
						</div>
					)
				})}
			</div>
		</div>
	)
}
