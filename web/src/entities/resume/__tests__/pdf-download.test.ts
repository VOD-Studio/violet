import { describe, expect, it } from "vitest";
import { parseContentDispositionFilename } from "../api/client";

describe("parseContentDispositionFilename", () => {
	it("decodes RFC 5987 UTF-8 filename* parameter", () => {
		expect(
			parseContentDispositionFilename(
				`attachment; filename="resume.pdf"; filename*=UTF-8''%E5%BC%A0%E4%B8%89-%E7%AE%80%E5%8E%86.pdf`,
				"fallback.pdf",
			),
		).toBe("张三-简历.pdf");
	});

	it("falls back to ASCII filename and default fallback", () => {
		expect(
			parseContentDispositionFilename(`attachment; filename="alice-cv.pdf"`, "fallback.pdf"),
		).toBe("alice-cv.pdf");
		expect(parseContentDispositionFilename(null, "fallback.pdf")).toBe("fallback.pdf");
	});
});
