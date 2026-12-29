package app.sang.core.films

/** `Content-Range: bytes 0-99/1000`. */
data class ContentRange(val first: Long, val last: Long, val size: Long?) {
    companion object {
        private val SHAPE = Regex("""bytes (\d{1,18})-(\d{1,18})/(\d{1,18}|\*)""")

        fun parse(header: String?): ContentRange? {
            val (first, last, size) = SHAPE.matchEntire(header?.trim() ?: return null)?.destructured ?: return null
            return ContentRange(first.toLong(), last.toLong(), size.toLongOrNull()).takeIf { it.last >= it.first }
        }
    }
}

/** What a `Range` header asks for, held to a film's size. */
sealed interface Asked {
    data object All : Asked
    data class Part(val range: LongRange) : Asked
    data object Impossible : Asked

    companion object {
        private val SHAPE = Regex("""bytes=(\d{0,18})-(\d{0,18})""")

        /** Several ranges at once, or anything odd, count as asking for all of it, as the rules allow. */
        fun parse(header: String?, size: Long): Asked {
            val (a, b) = SHAPE.matchEntire(header?.trim() ?: return All)?.destructured ?: return All
            if (a.isEmpty()) {
                val tail = b.toLongOrNull() ?: return All
                return if (tail == 0L || size == 0L) Impossible else Part(maxOf(0, size - tail) until size)
            }
            val first = a.toLong()
            val last = b.toLongOrNull() ?: (size - 1)
            return when {
                last < first && b.isNotEmpty() -> All
                first >= size -> Impossible
                else -> Part(first..minOf(last, size - 1))
            }
        }
    }
}
