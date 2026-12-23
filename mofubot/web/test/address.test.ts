import assert from "node:assert/strict";
import { test } from "node:test";
import { tidyAddress } from "../src/admin/address.ts";

test("整理粘贴来的接口地址", () => {
	const cases: [string, string, string][] = [
		["", "openai", ""],
		[" api.example.com ", "openai", "https://api.example.com/v1"],
		["https://api.example.com/v1/chat/completions", "openai", "https://api.example.com/v1"],
		["http://10.0.0.2:3000/", "openai", "http://10.0.0.2:3000/v1"],
		["https://api.example.com/api/v3/", "openai", "https://api.example.com/api/v3"],
		["https://api.example.com", "anthropic", "https://api.example.com"],
	];
	for (const [input, kind, want] of cases) assert.equal(tidyAddress(input, kind), want);
});
