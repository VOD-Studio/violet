import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RichTextInput, type RichTextInputProps } from "../RichTextInput";
import { filterSlashCommands, type SlashCommandCandidate } from "../slash-command";

const mofu = { id: "mofu", username: "mofu", displayName: "Mofu" };
const guest = { id: "guest", username: "guest", displayName: "来客" };
const commands: SlashCommandCandidate[] = [
	{
		id: "quiet",
		name: "quiet",
		aliases: ["安静"],
		description: "让我安静一会儿",
		source: "Mofu",
		owner: mofu,
		requiresMention: true,
	},
	{
		id: "draw",
		name: "draw",
		aliases: ["抽签"],
		description: "抽今天的签",
		source: "百宝箱",
		owner: mofu,
	},
	{ id: "weather", name: "weather", source: "天气", owner: guest },
];

interface HostProps extends Pick<RichTextInputProps, "commandCandidates" | "commandsLoading"> {
	onChange?: (value: string) => void;
	onSubmit?: () => void;
}

function Host({ commandCandidates = commands, commandsLoading, onChange, onSubmit }: HostProps) {
	const [value, setValue] = useState("");
	return (
		<RichTextInput
			commandCandidates={commandCandidates}
			commandsLoading={commandsLoading}
			layout="inline"
			mentionCandidates={[mofu, guest]}
			onChange={(next) => {
				setValue(next);
				onChange?.(next);
			}}
			onSubmit={onSubmit}
			renderEmojiPicker={() => null}
			submitOnEnter
			uploadFile={vi.fn()}
			value={value}
		/>
	);
}

/** 在末尾的文字节点里续写，光标停在最后。 */
function type(text: string) {
	const editor = screen.getByRole("textbox");
	const last = editor.lastChild;
	const node = last instanceof Text ? last : editor.appendChild(document.createTextNode(""));
	node.data += text;
	window.getSelection()?.setPosition(node, node.length);
	fireEvent.input(editor);
	return editor;
}

const names = () => screen.queryAllByRole("option").map((option) => option.textContent);

afterEach(() => {
	cleanup();
	window.getSelection()?.removeAllRanges();
});

describe("/ 命令提示", () => {
	it("列出命令、作用和提供方，方向键选中后填入输入框而不发送", () => {
		const onChange = vi.fn();
		const onSubmit = vi.fn();
		render(<Host onChange={onChange} onSubmit={onSubmit} />);
		const editor = type("/");
		expect(names()).toEqual([
			"/quiet/安静让我安静一会儿Mofu",
			"/draw/抽签抽今天的签百宝箱",
			"/weather天气",
		]);
		fireEvent.keyDown(editor, { key: "ArrowDown" });
		expect(editor.getAttribute("aria-activedescendant")).toBe(
			screen.getAllByRole("option")[1].id,
		);
		fireEvent.keyDown(editor, { key: "Enter" });
		expect(onChange).toHaveBeenLastCalledWith("/draw\u00a0");
		expect(onSubmit).not.toHaveBeenCalled();
		expect(screen.queryByRole("listbox")).toBeNull();
	});

	it("别名也能找到，需要提及的命令选中后补上提及", () => {
		const onChange = vi.fn();
		render(<Host onChange={onChange} />);
		type("/安");
		expect(names()).toHaveLength(1);
		fireEvent.click(screen.getByRole("option"));
		expect(onChange).toHaveBeenLastCalledWith("@(mofu:mofu)\u00a0/quiet\u00a0");
	});

	it("写全的命令回车直接发送，缺少提及时先补上", () => {
		const onSubmit = vi.fn();
		render(<Host onSubmit={onSubmit} />);
		const editor = type("/quiet");
		fireEvent.keyDown(editor, { key: "Enter" });
		expect(onSubmit).not.toHaveBeenCalled();
		expect(editor.textContent).toBe("@Mofu\u00a0/quiet\u00a0");
		editor.textContent = "";
		type("/抽签");
		fireEvent.keyDown(editor, { key: "Enter" });
		expect(onSubmit).toHaveBeenCalledOnce();
		expect(editor.textContent).toBe("/抽签");
	});

	it("只在正文开头触发，没有匹配时不拦截回车", () => {
		const onSubmit = vi.fn();
		render(<Host onSubmit={onSubmit} />);
		const editor = type("今天 /dr");
		expect(screen.queryByRole("listbox")).toBeNull();
		for (const text of ["/usr/bin", "/不存在"]) {
			editor.textContent = "";
			type(text);
			expect(screen.queryByRole("listbox")).toBeNull();
		}
		fireEvent.keyDown(editor, { key: "Enter" });
		expect(onSubmit).toHaveBeenCalledOnce();
	});

	it("Esc 收起提示并保留文字，读取中先占位", () => {
		const { rerender } = render(<Host commandCandidates={[]} commandsLoading />);
		const editor = type("/");
		expect(screen.getByText("正在读取命令…")).toBeTruthy();
		rerender(<Host />);
		expect(names()).toHaveLength(3);
		fireEvent.keyDown(editor, { key: "Escape" });
		expect(screen.queryByRole("listbox")).toBeNull();
		expect(editor.textContent).toBe("/");
	});
});

it("已经提及某个成员时按对象筛选", () => {
	const ids = (mention?: string) =>
		filterSlashCommands(commands, { text: "", mention }).map((command) => command.id);
	expect(ids("guest")).toEqual(["weather"]);
	expect(ids("someone")).toEqual(["draw", "weather"]);
	expect(ids()).toHaveLength(3);
});
