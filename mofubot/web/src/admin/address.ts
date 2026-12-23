/** 整理粘贴来的接口地址：补上协议与常见的 /v1，去掉多复制的接口路径 */
export function tidyAddress(value: string, kind: string): string {
	let address = value.trim().replace(/\/+$/, "");
	if (!address) return "";
	if (!/^https?:\/\//i.test(address)) address = `https://${address}`;
	if (kind !== "openai") return address;
	address = address.replace(/\/(chat\/completions|models)$/, "");
	return /^https?:\/\/[^/]+$/i.test(address) ? `${address}/v1` : address;
}
