/**
 * 文件名和内容清理工具
 * 以 IIFE 方式注入，通过 window.__ACE__ 暴露 API
 */
;(function () {
	const ACE = (window.__ACE__ = window.__ACE__ || {})

	/**
	 * 清理文件名，移除非法字符
	 */
	ACE.sanitizeFilename = function sanitizeFilename(name, maxLength, defaultName) {
		if (maxLength === undefined) maxLength = 50
		if (defaultName === undefined) defaultName = 'chat'
		if (!name) return defaultName

		let cleaned = name
			.replace(/^[/.]+/, '')
			.replace(/[\x00-\x1F<>:"/\\|?*]/g, '-')
			.replace(/\s+/g, '_')
			.replace(/-{2,}/g, '-')

		cleaned = cleaned.substring(0, maxLength) || defaultName
		return cleaned
	}

	/**
	 * HTML实体解码
	 */
	ACE.decodeHtmlEntities = function decodeHtmlEntities(text) {
		if (!text) return ''

		const entities = {
			'&lt;': '<',
			'&gt;': '>',
			'&amp;': '&',
			'&quot;': '"',
			'&#39;': "'",
			'&nbsp;': ' ',
			'&copy;': '\u00A9',
			'&reg;': '\u00AE',
			'&mdash;': '\u2014',
			'&ndash;': '\u2013',
		}

		let decoded = text
		for (const [entity, char] of Object.entries(entities)) {
			decoded = decoded.replace(new RegExp(entity, 'g'), char)
		}

		decoded = decoded.replace(/&#(\d+);/g, function (match, dec) {
			return String.fromCharCode(dec)
		})
		decoded = decoded.replace(/&#x([0-9a-fA-F]+);/g, function (match, hex) {
			return String.fromCharCode(parseInt(hex, 16))
		})

		return decoded
	}

	/**
	 * 清理多余换行
	 */
	ACE.cleanupNewlines = function cleanupNewlines(text) {
		if (!text) return ''
		return text.replace(/\n{4,}/g, '\n\n\n').trim()
	}

	/**
	 * 清理HTML标签（简单版本）
	 */
	ACE.stripHtmlTags = function stripHtmlTags(html) {
		if (!html) return ''
		return html.replace(/<[^>]*>/g, '')
	}
})()
