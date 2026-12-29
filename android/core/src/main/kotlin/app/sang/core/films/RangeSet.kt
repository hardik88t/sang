package app.sang.core.films

/** Which bytes of a film are here: sorted, never touching ranges of `[first, end)`. Not thread-safe. */
class RangeSet(from: List<LongRange> = emptyList()) {
    private val ranges = ArrayList<LongArray>()

    init {
        from.forEach { add(it.first, it.last + 1) }
    }

    val total: Long get() = ranges.sumOf { it[1] - it[0] }

    fun add(start: Long, end: Long) {
        require(start in 0..end) { "$start..$end" }
        if (start == end) return
        var first = start
        var last = end
        var i = ranges.indexOfFirst { it[1] >= start }
        if (i == -1) i = ranges.size
        while (i < ranges.size && ranges[i][0] <= last) {
            first = minOf(first, ranges[i][0])
            last = maxOf(last, ranges[i][1])
            ranges.removeAt(i)
        }
        ranges.add(i, longArrayOf(first, last))
    }

    /** The end of what is here without a break from `at`; `at` itself if that byte is missing. */
    fun endFrom(at: Long): Long = ranges.firstOrNull { at >= it[0] && at < it[1] }?.get(1) ?: at

    fun has(start: Long, end: Long): Boolean = start >= end || endFrom(start) >= end

    /** The first missing stretch at or after `at`, within `size`. */
    fun gapFrom(at: Long, size: Long): LongRange? {
        val start = endFrom(at)
        if (start >= size) return null
        val end = ranges.firstOrNull { it[0] > start }?.get(0) ?: size
        return start until minOf(end, size)
    }

    fun clear() = ranges.clear()

    fun toPairs(): List<List<Long>> = ranges.map { listOf(it[0], it[1]) }

    companion object {
        fun ofPairs(pairs: List<List<Long>>) = RangeSet().apply { pairs.forEach { (a, b) -> add(a, b) } }
    }
}
