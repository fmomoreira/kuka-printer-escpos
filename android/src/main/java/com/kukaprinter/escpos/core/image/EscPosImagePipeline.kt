package com.kukaprinter.escpos.core.image

import com.kukaprinter.escpos.core.model.ImageEncodeRequest

/** Platform image encoder. The React Native module only sees the Base64 result. */
interface EscPosImagePipeline {
    fun encodeBase64(imageBase64: String, request: ImageEncodeRequest): String
    fun encodeDrawable(drawableName: String, request: ImageEncodeRequest): String
    fun clearCache()
    fun close()
}
