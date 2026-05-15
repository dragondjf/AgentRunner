/**
 * Template import/export serialization utilities.
 *
 * Export format: JSON with version, metadata, and template array.
 * Import strategy: merge (new IDs, append sortOrder, dedup by title+content).
 */
import type { TemplateItem } from './db'

export interface TemplateExportData {
	version: number
	exportedAt: string
	source: string
	count: number
	templates: Omit<TemplateItem, 'id' | 'createdAt'>[]
}

const EXPORT_FILENAME = 'page-agent-templates.json'
const EXPORT_VERSION = 1

/**
 * Export custom templates (isBuiltin=false) to a downloadable JSON file.
 */
export function exportTemplates(templates: TemplateItem[]): void {
	const customTemplates = templates.filter((t) => !t.isBuiltin)
	if (customTemplates.length === 0) {
		alert('没有可导出的自定义模板')
		return
	}

	const data: TemplateExportData = {
		version: EXPORT_VERSION,
		exportedAt: new Date().toISOString(),
		source: 'PageAgent Extension',
		count: customTemplates.length,
		templates: customTemplates.map(({ id: _, createdAt: __, ...rest }) => rest),
	}

	const json = JSON.stringify(data, null, 2)
	const blob = new Blob([json], { type: 'application/json' })
	const url = URL.createObjectURL(blob)

	const a = document.createElement('a')
	a.href = url
	a.download = EXPORT_FILENAME
	document.body.appendChild(a)
	a.click()
	document.body.removeChild(a)
	URL.revokeObjectURL(url)
}

/**
 * Parse a template export JSON file and return normalized TemplateItem[].
 * - Assigns new UUIDs
 * - isBuiltin forced to false
 * - sortOrder appended after existing max
 * - Deduplicates by title+content match
 *
 * @param text Raw JSON string content of the uploaded file
 * @param existingTemplates Current templates in DB for dedup reference
 * @returns Array of new TemplateItems ready for DB insertion
 */
export async function parseImportTemplates(
	text: string,
	existingTemplates: TemplateItem[]
): Promise<{ imported: TemplateItem[]; skipped: number; errors: string[] }> {
	const errors: string[] = []
	const imported: TemplateItem[] = []
	let skipped = 0

	let data: unknown
	try {
		data = JSON.parse(text)
	} catch {
		return { imported: [], skipped: 0, errors: ['JSON 格式错误，请检查文件内容'] }
	}

	if (!data || typeof data !== 'object') {
		return { imported: [], skipped: 0, errors: ['无效的文件格式'] }
	}

	const parsed = data as Record<string, unknown>

	if (!Array.isArray(parsed.templates) || parsed.templates.length === 0) {
		errors.push('文件中没有找到模板数据')
		return { imported, skipped, errors }
	}

	const now = Date.now()
	const maxOrder =
		existingTemplates.length > 0 ? Math.max(...existingTemplates.map((t) => t.sortOrder)) : 10

	for (let i = 0; i < (parsed.templates as unknown[]).length; i++) {
		const raw = (parsed.templates as unknown[])[i]
		if (!raw || typeof raw !== 'object') {
			errors.push(`第 ${i + 1} 条：数据格式不正确`)
			continue
		}

		const item = raw as Record<string, unknown>
		if (
			!item.title ||
			!item.content ||
			typeof item.title !== 'string' ||
			typeof item.content !== 'string'
		) {
			errors.push(`第 ${i + 1} 条：缺少 title 或 content 字段`)
			continue
		}

		// Deduplicate against existing templates by title+content
		const dup = existingTemplates.find((t) => t.title === item.title && t.content === item.content)
		if (dup) {
			skipped++
			continue
		}

		imported.push({
			id: crypto.randomUUID(),
			title: item.title,
			content: item.content,
			sortOrder: maxOrder + i * 10 + 10,
			isBuiltin: false,
			isEnabled: item.isEnabled !== false,
			createdAt: now,
		})
	}

	return { imported, skipped, errors }
}
