package com.kukaprinter.escpos.core.cache

/**
 * Least-recently-used cache bounded by a byte budget instead of a fixed entry count.
 * A single entry heavier than [maxBytes] is refused so one huge image cannot
 * wipe every other cached logo.
 */
class ByteBoundedLruCache<V>(
    private val maxBytes: Long,
    private val weigher: (V) -> Long,
) {
    init {
        require(maxBytes > 0L) { "maxBytes must be positive" }
    }

    private val lock = Any()
    private val map = LinkedHashMap<String, Entry<V>>(16, 0.75f, true)
    private var usedBytes = 0L

    val size: Int
        get() = synchronized(lock) { map.size }

    val byteSize: Long
        get() = synchronized(lock) { usedBytes }

    fun get(key: String): V? = synchronized(lock) { map[key]?.value }

    fun put(key: String, value: V) {
        val weight = weigher(value).coerceAtLeast(1L)
        synchronized(lock) {
            removeLocked(key)
            if (weight > maxBytes) return
            map[key] = Entry(value, weight)
            usedBytes += weight
            evictLocked()
        }
    }

    fun clear() {
        synchronized(lock) {
            map.clear()
            usedBytes = 0L
        }
    }

    private fun removeLocked(key: String) {
        val removed = map.remove(key) ?: return
        usedBytes -= removed.weight
        if (usedBytes < 0L) usedBytes = 0L
    }

    private fun evictLocked() {
        val iterator = map.entries.iterator()
        while (usedBytes > maxBytes && iterator.hasNext()) {
            val eldest = iterator.next()
            usedBytes -= eldest.value.weight
            iterator.remove()
        }
        if (usedBytes < 0L) usedBytes = 0L
    }

    private class Entry<V>(val value: V, val weight: Long)
}
