import { expect, it, vi } from "vitest";
import { createLinkDeck, deckOrder } from "../link-deck";

it("往前翻时下一张在第二位，往回翻时换成上一张", () => {
	expect(deckOrder(4, 0, 1)).toEqual([0, 1, 2, 3]);
	expect(deckOrder(4, 0, -1)).toEqual([0, 3, 1, 2]);
	expect(deckOrder(3, 2, 1)).toEqual([2, 0, 1]);
});

const setup = () => {
	const onTop = vi.fn();
	const deck = createLinkDeck(
		4,
		() => 300,
		() => true,
		onTop,
	);
	return { deck, onTop };
};

it("推得不够远弹回，够远或甩得快才翻过去", () => {
	const { deck, onTop } = setup();
	deck.grab();
	deck.drag(-60);
	deck.release(0);
	expect(onTop).not.toHaveBeenCalled();
	expect(deck.cards[0].x.get()).toBe(0);

	deck.grab();
	deck.drag(-120);
	deck.release(0);
	expect(onTop).toHaveBeenLastCalledWith(1);

	deck.grab();
	deck.drag(40);
	deck.release(600);
	expect(onTop, "往右甩回到上一张").toHaveBeenLastCalledWith(0);
});

it("推开时松手前往回甩，留在原处", () => {
	const { deck, onTop } = setup();
	deck.grab();
	deck.drag(-150);
	deck.release(500);
	expect(onTop).not.toHaveBeenCalled();
});

it("推着上面一张走，下面一张跟着往前", () => {
	const { deck } = setup();
	const before = deck.cards[1].scale.get();
	deck.grab();
	deck.drag(-150);
	expect(deck.cards[1].scale.get()).toBeGreaterThan(before);
	expect(deck.cards[0].zIndex.get()).toBeGreaterThan(deck.cards[1].zIndex.get());
});

it("翻过头尾相接", () => {
	const { deck, onTop } = setup();
	deck.turn(-1);
	expect(onTop).toHaveBeenLastCalledWith(3);
	deck.turn(1);
	expect(onTop).toHaveBeenLastCalledWith(0);
});
