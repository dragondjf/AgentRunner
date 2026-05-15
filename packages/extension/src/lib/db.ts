import type { HistoricalEvent } from '@page-agent/core'
import { type DBSchema, type IDBPDatabase, openDB } from 'idb'

const DB_NAME = 'page-agent-ext'
const DB_VERSION = 3

// ── Template types ──

export interface TemplateItem {
	id: string
	title: string
	content: string
	sortOrder: number
	isBuiltin: boolean
	isEnabled: boolean
	createdAt: number
}

// ── Existing session record (unchanged) ──
export interface SessionRecord {
	id: string
	task: string
	history: HistoricalEvent[]
	status: 'completed' | 'error' | 'stopped' | 'interrupted'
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
	templates: {
		key: string
		value: TemplateItem
		indexes: { 'by-order': number }
	}
}

let dbPromise: Promise<IDBPDatabase<PageAgentDB>> | null = null

export function getDB() {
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

				// v3 → add templates store
				if (oldVersion < 3) {
					const tplStore = db.createObjectStore('templates', { keyPath: 'id' })
					tplStore.createIndex('by-order', 'sortOrder')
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

/** Get all sessions for a given conversation, ordered by createdAt asc */
export async function getSessionsByConversation(conversationId: string): Promise<SessionRecord[]> {
	const db = await getDB()
	const range = IDBKeyRange.only(conversationId)
	const all = await db.getAllFromIndex('sessions', 'by-conversation', range)
	return all.sort((a, b) => a.createdAt - b.createdAt)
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

// ── Templates API ──

/** 5 built-in default templates */
const BUILTIN_TEMPLATES: Omit<TemplateItem, 'id' | 'createdAt'>[] = [
	{
		title: '基础表格提取',
		content: '把这个网页里的表格提取出来，转成 Markdown 表格。',
		sortOrder: 1,
		isBuiltin: true,
		isEnabled: true,
	},
	{
		title: '指定字段抓取',
		content: '从这页产品信息中，帮我提取商品名称、价格、规格、用户评分，整理成表格。',
		sortOrder: 2,
		isBuiltin: true,
		isEnabled: true,
	},
	{
		title: '清单/列表转表格',
		content: '网页上有一份多列清单，帮我转换成表格形式，每列对应一个字段。',
		sortOrder: 3,
		isBuiltin: true,
		isEnabled: true,
	},
	{
		title: '多页批量汇总',
		content: '这个网站有搜索结果，每页结构都一样，帮我提取所有条目的标题和链接，汇总成一张表。',
		sortOrder: 4,
		isBuiltin: true,
		isEnabled: true,
	},
	{
		title: '提取后清洗标准化',
		content: '提取表格后，把价格列的单位统一去掉，只保留数字，日期统一转成 YYYY-MM-DD 格式。',
		sortOrder: 5,
		isBuiltin: true,
		isEnabled: true,
	},
]

/** Seed builtin templates only when the store is empty (lazy init on first call) */
async function ensureSeedTemplates(): Promise<void> {
	const db = await getDB()
	const count = await db.count('templates')
	if (count > 0) return

	const now = Date.now()
	for (const tpl of BUILTIN_TEMPLATES) {
		await db.put('templates', { ...tpl, id: crypto.randomUUID(), createdAt: now })
	}
}

/** List all templates sorted by sortOrder asc */
export async function listTemplates(): Promise<TemplateItem[]> {
	await ensureSeedTemplates()
	const db = await getDB()
	const all = await db.getAllFromIndex('templates', 'by-order')
	return all
}

/** List only enabled templates for homepage display */
export async function listEnabledTemplates(): Promise<TemplateItem[]> {
	return (await listTemplates()).filter((t) => t.isEnabled)
}

/** Get template by ID */
export async function getTemplate(id: string): Promise<TemplateItem | undefined> {
	await ensureSeedTemplates()
	const db = await getDB()
	return db.get('templates', id)
}

/** Create a new custom template. sortOrder is auto-assigned as max+10. */
export async function createTemplate(
	data: Pick<TemplateItem, 'title' | 'content'>
): Promise<TemplateItem> {
	await ensureSeedTemplates()
	const db = await getDB()
	const all = await db.getAll('templates')
	const maxOrder = all.reduce((m, t) => Math.max(m, t.sortOrder), 0)
	const now = Date.now()
	const record: TemplateItem = {
		id: crypto.randomUUID(),
		title: data.title,
		content: data.content,
		sortOrder: maxOrder + 10,
		isBuiltin: false,
		isEnabled: true,
		createdAt: now,
	}
	await db.put('templates', record)
	return record
}

/** Update an existing template (full replace except id/createdAt/isBuiltin) */
export async function updateTemplate(
	id: string,
	partial: Partial<Pick<TemplateItem, 'title' | 'content' | 'sortOrder' | 'isEnabled'>>
): Promise<TemplateItem | undefined> {
	const db = await getDB()
	const existing = await db.get('templates', id)
	if (!existing) return undefined
	const updated: TemplateItem = { ...existing, ...partial }
	await db.put('templates', updated)
	return updated
}

/** Delete a custom template. Builtin templates cannot be deleted. */
export async function deleteTemplate(id: string): Promise<boolean> {
	const db = await getDB()
	const existing = await db.get('templates', id)
	if (!existing || existing.isBuiltin) return false
	await db.delete('templates', id)
	return true
}

/**
 * Reorder templates by swapping sortOrder values of adjacent items.
 * @param id - Template to move
 * @param direction - 'up' (decrease sortOrder) or 'down' (increase sortOrder)
 * @returns Updated list after reorder, or null if move not possible
 */
export async function reorderTemplate(
	id: string,
	direction: 'up' | 'down'
): Promise<TemplateItem[] | null> {
	const db = await getDB()
	const all = await listTemplates()
	const idx = all.findIndex((t) => t.id === id)
	if (idx < 0) return null

	const swapIdx = direction === 'up' ? idx - 1 : idx + 1
	if (swapIdx < 0 || swapIdx >= all.length) return null

	// Swap sortOrder values
	const tmp = all[idx].sortOrder
	all[idx].sortOrder = all[swapIdx].sortOrder
	all[swapIdx].sortOrder = tmp

	await db.put('templates', all[idx])
	await db.put('templates', all[swapIdx])

	return all.sort((a, b) => a.sortOrder - b.sortOrder)
}
