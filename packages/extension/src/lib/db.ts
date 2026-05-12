import type { HistoricalEvent } from '@page-agent/core'
import { type DBSchema, type IDBPDatabase, openDB } from 'idb'

const DB_NAME = 'page-agent-ext'
const DB_VERSION = 2

// ── Existing session record (unchanged) ──
export interface SessionRecord {
	id: string
	task: string
	history: HistoricalEvent[]
	status: 'completed' | 'error'
	createdAt: number
	/** Foreign key: links to the conversation this turn belongs to */
	conversationId?: string
}

// ── Multi-turn conversation types ──

export interface ChatTurn {
	id: string
	task: string
	result: string
	success: boolean
	timestamp: number
	stepCount?: number
	sessionId?: string
}

export interface ConversationRecord {
	id: string
	title: string
	turns: ChatTurn[]
	createdAt: number
	lastActiveAt: number
}

interface PageAgentDB extends DBSchema {
	sessions: {
		key: string
		value: SessionRecord
		indexes: { 'by-created': number; 'by-conversation': string }
	}
	conversations: {
		key: string
		value: ConversationRecord
		indexes: { 'by-updated': number }
	}
}

let dbPromise: Promise<IDBPDatabase<PageAgentDB>> | null = null

function getDB() {
	if (!dbPromise) {
		dbPromise = openDB<PageAgentDB>(DB_NAME, DB_VERSION, {
			upgrade(db, oldVersion, _newVersion, transaction) {
				// v1 → create sessions store
				if (!db.objectStoreNames.contains('sessions')) {
					const store = db.createObjectStore('sessions', { keyPath: 'id' })
					store.createIndex('by-created', 'createdAt')
				}

				// v2 → add conversations store + by-conversation index on sessions
				if (oldVersion < 2) {
					// New conversations store
					const convStore = db.createObjectStore('conversations', { keyPath: 'id' })
					convStore.createIndex('by-updated', 'lastActiveAt')

					// Add by-conversation index to existing sessions store via the implicit version-change tx
					const sessStore = transaction.objectStore('sessions')
					if (!sessStore.indexNames.contains('by-conversation')) {
						sessStore.createIndex('by-conversation', 'conversationId')
					}
				}
			},
		})
	}
	return dbPromise
}

// ── Sessions API (existing) ──

export async function saveSession(
	session: Omit<SessionRecord, 'id' | 'createdAt'>
): Promise<SessionRecord> {
	const db = await getDB()
	const record: SessionRecord = {
		...session,
		id: crypto.randomUUID(),
		createdAt: Date.now(),
	}
	await db.put('sessions', record)
	return record
}

/** List sessions, newest first */
export async function listSessions(): Promise<SessionRecord[]> {
	const db = await getDB()
	const all = await db.getAllFromIndex('sessions', 'by-created')
	return all.reverse()
}

export async function getSession(id: string): Promise<SessionRecord | undefined> {
	const db = await getDB()
	return db.get('sessions', id)
}

export async function deleteSession(id: string): Promise<void> {
	const db = await getDB()
	await db.delete('sessions', id)
}

export async function clearSessions(): Promise<void> {
	const db = await getDB()
	await db.clear('sessions')
}

// ── Conversations API (new) ──

/** Max stored conversations per user */
export const MAX_CONVERSATIONS = 50
/** Max turns per conversation */
export const MAX_TURNS_PER_CONV = 20

/**
 * Create a new conversation record.
 * Auto-evicts oldest conversations when capacity is reached.
 */
export async function createConversation(title: string): Promise<ConversationRecord> {
	const db = await getDB()

	// Evict oldest if at capacity
	const count = await db.count('conversations')
	if (count >= MAX_CONVERSATIONS) {
		const all = await db.getAllFromIndex('conversations', 'by-updated')
		if (all.length > 0) {
			await db.delete('conversations', all[0].id)
			// Also delete linked sessions
			const linked = await db.getAllFromIndex('sessions', 'by-conversation')
			for (const s of linked) {
				if (s.conversationId === all[0].id) {
					await db.delete('sessions', s.id)
				}
			}
		}
	}

	const now = Date.now()
	const record: ConversationRecord = {
		id: crypto.randomUUID(),
		title,
		turns: [],
		createdAt: now,
		lastActiveAt: now,
	}
	await db.put('conversations', record)
	return record
}

/** Get conversation by ID */
export async function getConversation(id: string): Promise<ConversationRecord | undefined> {
	const db = await getDB()
	return db.get('conversations', id)
}

/** List conversations ordered by lastActiveAt desc (most recent first) */
export async function listConversations(): Promise<ConversationRecord[]> {
	const db = await getDB()
	const all = await db.getAllFromIndex('conversations', 'by-updated')
	return all.reverse()
}

/** Update a conversation (full replace of turns + metadata) */
export async function updateConversation(record: ConversationRecord): Promise<void> {
	const db = await getDB()
	record.lastActiveAt = Date.now()
	await db.put('conversations', record)
}

/** Delete a conversation and its linked sessions */
export async function deleteConversation(id: string): Promise<void> {
	const db = await getDB()
	await db.delete('conversations', id)
	// Clean up linked sessions
	const range = IDBKeyRange.only(id)
	let cursor = await db
		.transaction('sessions', 'readwrite')
		.store.index('by-conversation')
		.openCursor(range)
	while (cursor) {
		cursor.delete()
		cursor = await cursor.continue()
	}
}

/** Clear all conversations and sessions */
export async function clearConversations(): Promise<void> {
	const db = await getDB()
	await db.clear('conversations')
	await db.clear('sessions')
}

/** Append a turn to conversation, enforce MAX_TURNS_PER_CONV */
export async function appendTurn(
	conversationId: string,
	turn: Omit<ChatTurn, 'id'>
): Promise<ConversationRecord | undefined> {
	const db = await getDB()
	const conv = await db.get('conversations', conversationId)
	if (!conv) return undefined

	const newTurn: ChatTurn = { ...turn, id: crypto.randomUUID() }
	conv.turns.push(newTurn)

	// Enforce max turns (keep most recent)
	if (conv.turns.length > MAX_TURNS_PER_CONV) {
		conv.turns = conv.turns.slice(conv.turns.length - MAX_TURNS_PER_CONV)
	}

	conv.lastActiveAt = Date.now()

	// Auto-generate title from first turn if still default
	if (conv.turns.length === 1 && (conv.title === '新对话' || !conv.title)) {
		conv.title = turn.task.slice(0, 40) + (turn.task.length > 40 ? '...' : '')
	}

	await db.put('conversations', conv)
	return conv
}
