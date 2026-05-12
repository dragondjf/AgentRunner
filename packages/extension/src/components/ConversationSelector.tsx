import { MessageSquarePlus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { type ConversationRecord, deleteConversation, listConversations } from '@/lib/db'
import { cn } from '@/lib/utils'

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

interface ConversationSelectorProps {
	conversation: ConversationRecord | null
	onSelect: (conv: ConversationRecord) => void
	onNewChat: () => void
}

export function ConversationSelector({
	conversation,
	onSelect,
	onNewChat,
}: ConversationSelectorProps) {
	const [open, setOpen] = useState(false)
	const [conversations, setConversations] = useState<ConversationRecord[]>([])
	const containerRef = useRef<HTMLDivElement>(null)

	// Load conversations list when opened
	useEffect(() => {
		if (!open) return
		listConversations().then(setConversations).catch(console.error)
	}, [open])

	// Close on outside click
	useEffect(() => {
		if (!open) return
		function handleClick(e: MouseEvent) {
			if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
				setOpen(false)
			}
		}
		document.addEventListener('mousedown', handleClick)
		return () => document.removeEventListener('mousedown', handleClick)
	}, [open])

	const handleDelete = async (e: React.MouseEvent, id: string) => {
		e.stopPropagation()
		await deleteConversation(id)
		setConversations((prev) => prev.filter((c) => c.id !== id))
	}

	return (
		<div ref={containerRef} className="relative">
			<Button
				variant="ghost"
				size="sm"
				onClick={() => setOpen(!open)}
				className={cn(
					'cursor-pointer text-[11px] h-6 px-2 gap-1 max-w-[160px] truncate',
					open && 'bg-muted'
				)}
				title={conversation?.title || '切换对话'}
			>
				<span className="truncate">{conversation?.title || '选择对话'}</span>
				<span className="text-muted-foreground/50 text-[9px]">{open ? '▾' : '▸'}</span>
			</Button>

			{/* Dropdown */}
			{open && (
				<div className="absolute top-full left-0 mt-1 w-72 bg-popover border rounded-lg shadow-lg z-50 max-h-80 flex flex-col overflow-hidden">
					{/* New chat button */}
					<button
						type="button"
						onClick={() => {
							setOpen(false)
							onNewChat()
						}}
						className="flex items-center gap-2 px-3 py-2 text-xs font-medium hover:bg-muted transition-colors border-b cursor-pointer"
					>
						<MessageSquarePlus className="size-3.5" />
						新对话
					</button>

					{/* Conversation list */}
					<div className="flex-1 overflow-y-auto">
						{conversations.length === 0 && (
							<div className="px-3 py-4 text-center text-xs text-muted-foreground">
								暂无历史对话
							</div>
						)}

						{conversations.map((conv) => (
							<button
								key={conv.id}
								type="button"
								onClick={() => {
									setOpen(false)
									onSelect(conv)
								}}
								className={cn(
									'w-full text-left px-3 py-2.5 border-b last:border-b-0 hover:bg-muted/50 transition-colors group flex items-start gap-2',
									conversation?.id === conv.id && 'bg-muted/70'
								)}
							>
								<div className="flex-1 min-w-0">
									<p className="text-xs font-medium truncate">{conv.title}</p>
									<p className="text-[10px] text-muted-foreground mt-0.5">
										{conv.turns.length} 轮 · {timeAgo(conv.lastActiveAt)}
									</p>
									{/* Preview of last turn */}
									{conv.turns.length > 0 && (
										<p className="text-[10px] text-muted-foreground/70 mt-1 line-clamp-1">
											{conv.turns[conv.turns.length - 1].task}
										</p>
									)}
								</div>

								{/* Delete button */}
								<button
									type="button"
									onClick={(e) => handleDelete(e, conv.id)}
									className="shrink-0 p-0.5 opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-all"
									title="删除此对话"
								>
									<Trash2 className="size-3" />
								</button>
							</button>
						))}
					</div>
				</div>
			)}
		</div>
	)
}
