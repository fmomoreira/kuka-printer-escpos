package com.kukaprinter.escpos.core.bluetooth

import com.kukaprinter.escpos.core.model.WriteConfig

/**
 * Writes a payload in fixed-size chunks, flushing every chunk and sleeping only
 * between chunks. The final chunk is not followed by a delay.
 */
class ChunkedByteWriter(
    private val sleeper: (Long) -> Unit = { millis ->
        if (millis > 0L) Thread.sleep(millis)
    },
) {
    fun write(sink: ByteSink, data: ByteArray, config: WriteConfig) {
        if (data.isEmpty()) return
        val chunkSize = config.chunkSize.coerceIn(1, 4096)
        val delayMs = config.delayMs.coerceIn(0, 200)
        var offset = 0
        while (offset < data.size) {
            val length = minOf(chunkSize, data.size - offset)
            sink.write(data, offset, length)
            sink.flush()
            offset += length
            if (offset < data.size && delayMs > 0) {
                sleeper(delayMs.toLong())
            }
        }
    }
}
