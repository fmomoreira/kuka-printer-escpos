package com.kukaprinter.escpos.core.escpos

import com.kukaprinter.escpos.core.model.ImageEncodeRequest
import com.kukaprinter.escpos.core.model.ImageProtocol
import com.kukaprinter.escpos.core.model.KukaPrinterException
import com.kukaprinter.escpos.core.model.PrinterErrorCode
import com.kukaprinter.escpos.core.model.TextAlign
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class InputValidatorsTest {
    @Test
    fun normalizeMacUppercasesAndAcceptsDashOrBareForms() {
        assertEquals("AA:BB:CC:DD:EE:FF", InputValidators.normalizeMac(" aa:bb:cc:dd:ee:ff "))
        assertEquals("AA:BB:CC:DD:EE:FF", InputValidators.normalizeMac("aa-bb-cc-dd-ee-ff"))
        assertEquals("0A:1B:2C:3D:4E:5F", InputValidators.normalizeMac("0a1b2c3d4e5f"))
        assertTrue(InputValidators.isValidMac("aa:bb:cc:dd:ee:ff"))
    }

    @Test
    fun normalizeMacRejectsInvalidAddresses() {
        assertInvalidMac("")
        assertInvalidMac("AA:BB")
        assertInvalidMac("zz:bb:cc:dd:ee:ff")
        assertInvalidMac("AA:BB:CC:DD:EE:FF:11")
        assertInvalidMac("AA:BB:CC:DD:EE")
        assertFalse(InputValidators.isValidMac("not-a-mac"))
    }

    @Test
    fun drawableNameMatchesTheAndroidResourcePattern() {
        assertTrue(InputValidators.isValidDrawableName("meu_logo"))
        assertTrue(InputValidators.isValidDrawableName("logo2"))
        assertTrue(InputValidators.isValidDrawableName("_logo"))
        assertInvalidDrawable("Meu")
        assertInvalidDrawable("logo.png")
        assertInvalidDrawable("../logo")
        assertInvalidDrawable("")
        assertInvalidDrawable("logo-name")
    }

    @Test
    fun base64LimitRejectsOversizedPayloadsAndDecodesSmallOnes() {
        val limit = 16
        try {
            InputValidators.requireBase64WithinLimit("A".repeat(40), limit)
            fail("expected PAYLOAD_TOO_LARGE")
        } catch (error: KukaPrinterException) {
            assertEquals(PrinterErrorCode.PAYLOAD_TOO_LARGE, error.code)
        }

        val decoded = Base64Payloads.decode("YWI=", limit)
        assertEquals(2, decoded.size)
        assertEquals('a'.code.toByte(), decoded[0])
        assertEquals('b'.code.toByte(), decoded[1])
    }

    @Test
    fun base64DecodeRejectsIllegalCharactersAndKeepsEmptyPayloads() {
        try {
            Base64Payloads.decode("!!!!", maxDecodedBytes = 32)
            fail("expected INVALID_BASE64")
        } catch (error: KukaPrinterException) {
            assertEquals(PrinterErrorCode.INVALID_BASE64, error.code)
        }
        assertEquals(0, Base64Payloads.decode("", maxDecodedBytes = 32).size)
        assertEquals(2, Base64Payloads.decode("YWI=\n", maxDecodedBytes = 32).size)
    }

    @Test
    fun stripDataUriKeepsRawBase64Untouched() {
        assertEquals("abcd", InputValidators.stripDataUri("data:image/png;base64,abcd"))
        assertEquals("abcd", InputValidators.stripDataUri("  abcd  "))
        assertEquals("no-comma", InputValidators.stripDataUri("no-comma"))
    }

    @Test
    fun snapsPaperWidthTargetWidthStripAndContrast() {
        assertEquals(576, InputValidators.snapPaperWidth(576))
        assertEquals(576, InputValidators.snapPaperWidth(580))
        assertEquals(192, InputValidators.snapPaperWidth(100))
        assertEquals(640, InputValidators.snapPaperWidth(900))

        assertEquals(96, InputValidators.snapTargetWidth(100, 384))
        assertEquals(384, InputValidators.snapTargetWidth(1000, 384))
        assertEquals(64, InputValidators.snapTargetWidth(10, 384))

        assertEquals(16, InputValidators.snapStripHeight(8))
        assertEquals(255, InputValidators.snapStripHeight(300))
        assertEquals(128, InputValidators.snapStripHeight(128))

        assertEquals(2.5, InputValidators.snapContrast(3.0), 0.0)
        assertEquals(0.5, InputValidators.snapContrast(0.1), 0.0)
        assertEquals(1.0, InputValidators.snapContrast(Double.NaN), 0.0)
    }

    @Test
    fun normalizeImageRequestParsesAlignProtocolAndTargetHeight() {
        val normalized = InputValidators.normalizeImageRequest(
            ImageEncodeRequest(
                maxWidthPx = 320,
                paperWidthPx = 580,
                align = "left",
                dithering = false,
                cropTransparent = true,
                contrastBoost = 9.0,
                protocol = "esc_star",
                stripHeightPx = 4,
            ),
        )
        assertEquals(320, normalized.maxWidthPx)
        assertEquals(576, normalized.paperWidthPx)
        assertEquals(TextAlign.LEFT, normalized.align)
        assertEquals(ImageProtocol.ESC_STAR, normalized.protocol)
        assertEquals(16, normalized.stripHeightPx)
        assertEquals(2.5, normalized.contrastBoost, 0.0)
        assertFalse(normalized.dithering)

        assertEquals(TextAlign.CENTER, InputValidators.normalizeImageRequest(sampleRequest(align = "nope")).align)
        assertEquals(ImageProtocol.GS_V_0, InputValidators.normalizeImageRequest(sampleRequest(protocol = "gs_v_0")).protocol)
        assertEquals(25, InputValidators.targetHeight(sourceWidth = 100, sourceHeight = 50, targetWidth = 50))
        assertEquals(2048, InputValidators.targetHeight(sourceWidth = 10, sourceHeight = 10_000, targetWidth = 100))
        assertEquals(5_000, InputValidators.snapDiscoveryDuration(5_000))
        assertEquals(2_000, InputValidators.snapDiscoveryDuration(100))
        assertEquals(15_000, InputValidators.snapDiscoveryDuration(99_000))

        val write = InputValidators.normalizeWrite(chunkSize = 8, delayMs = 500)
        assertEquals(64, write.chunkSize)
        assertEquals(200, write.delayMs)
    }

    private fun sampleRequest(align: String = "center", protocol: String = "gs_v_0") = ImageEncodeRequest(
        maxWidthPx = 384,
        paperWidthPx = 384,
        align = align,
        dithering = true,
        cropTransparent = true,
        contrastBoost = 1.15,
        protocol = protocol,
        stripHeightPx = 128,
    )

    private fun assertInvalidMac(input: String) {
        try {
            InputValidators.normalizeMac(input)
            fail("expected INVALID_MAC for '$input'")
        } catch (error: KukaPrinterException) {
            assertEquals(PrinterErrorCode.INVALID_MAC, error.code)
        }
    }

    private fun assertInvalidDrawable(name: String) {
        try {
            InputValidators.requireDrawableName(name)
            fail("expected INVALID_DRAWABLE_NAME for '$name'")
        } catch (error: KukaPrinterException) {
            assertEquals(PrinterErrorCode.INVALID_DRAWABLE_NAME, error.code)
        }
    }
}
