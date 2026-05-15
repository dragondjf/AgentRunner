import { ArrowLeft, Download, MessageSquare, RotateCcw, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { SessionExportButton } from '@/components/SessionExportButton'
import { ChatTurnCard, EventCard } from '@/components/cards'
import { Button } from '@/components/ui/button'
import {
	type ConversationRecord,
	type SessionRecord,
	deleteConversation,
	getConversation,
	getSession,
	listSessions,
} from '@/lib/db'
import { fromConversation } from '@/lib/session-export'

export function HistoryDetail({
	sessionId,
	onBack,
	onRerun,
	onContinueConversation,
}: {
	sessionId: string
	onBack: () => void
	onRerun: (task: string) => void
	/** Optional callback for "continue this conversation" */
	onContinueConversation?: (conv: ConversationRecord) => void
}) {
	const [session, setSession] = useState<SessionRecord | null>(null)
	const [conversation, setConversation] = useState<ConversationRecord | null>(null)

	useEffect(() => {
		// Try loading as session first (backward compat), then as conversation
		Promise.all([getSession(sessionId), getConversation(sessionId)]).then(([sess, conv]) => {
			setSession(sess ?? null)
			setConversation(conv ?? null)
		})
	}, [sessionId])

	if (!session && !conversation) {
		return (
			<div className="flex items-center justify-center h-screen text-xs text-muted-foreground">
				加载中...
			</div>
		)
	}

	// If it's a conversation, show Q&A turn view
	if (conversation) {
		return (
			<div className="flex flex-col h-screen bg-background">
				{/* Header */}
				<header className="flex items-center gap-2 border-b px-3 py-2">
					<Button variant="ghost" size="icon-sm" onClick={onBack} className="cursor-pointer">
						<ArrowLeft className="size-3.5" />
					</Button>
					<span className="text-sm font-medium truncate flex-1">{conversation.title}</span>
					<span className="text-[10px] text-muted-foreground flex items-center gap-1">
						<MessageSquare className="size-3" />
						{conversation.turns.length} 轮
					</span>
					<SessionExportButton
						data={fromConversation(conversation)}
						trigger={<Download className="size-3.5" />}
						triggerClassName="cursor-pointer p-1 hover:bg-muted rounded-sm transition-colors"
					/>
				</header>

				{/* Turns list */}
				<div className="flex-1 overflow-y-auto p-3 space-y-2">
					{conversation.turns.map((turn, index) => (
						<ChatTurnCard key={turn.id} turn={turn} index={index} />
					))}
				</div>

				{/* Footer actions */}
				<footer className="border-t p-3 flex items-center gap-2">
					{onContinueConversation && (
						<Button
							size="sm"
							variant="default"
							onClick={() => onContinueConversation(conversation)}
							className="cursor-pointer text-xs"
						>
							<MessageSquare className="size-3 mr-1" />
							继续此对话
						</Button>
					)}
					<button
						type="button"
						onClick={async () => {
							await deleteConversation(conversation.id)
							onBack()
						}}
						className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-destructive transition-colors cursor-pointer ml-auto"
					>
						<Trash2 className="size-3" />
						删除对话
					</button>
				</footer>
			</div>
		)
	}

	// Fallback: legacy session detail view (backward compatible)
	return (
		<div className="flex flex-col h-screen bg-background">
			<header className="flex items-center gap-2 border-b px-3 py-2">
				<Button variant="ghost" size="icon-sm" onClick={onBack} className="cursor-pointer">
					<ArrowLeft className="size-3.5" />
				</Button>
				<span className="text-sm font-medium truncate">历史记录</span>
			</header>

			<div className="border-b px-3 py-2 bg-muted/30">
				<div className="text-[10px] text-muted-foreground uppercase tracking-wide">任务</div>
				<div className="text-xs font-medium" title={session.task}>
					{session.task}
				</div>
				<div className="mt-2 flex items-center gap-2">
					<button
						type="button"
						onClick={() => onRerun(session.task)}
						className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
					>
						<RotateCcw className="size-3" />
						重新运行
					</button>
				</div>
			</div>

			<div className="flex-1 overflow-y-auto p-3 space-y-2">
				{session.history.map((event, index) => (
					<EventCard key={index} event={event} currentTask={session.task} />
				))}
			</div>
		</div>
	)
}
