import { LANGUAGES, language, switchLanguage } from "./i18n.ts";
import { Seg } from "./ui.tsx";

/** 界面的语言，每种都用它自己的文字写 */
export const LanguagePicker = ({ className }: { className?: string }) => (
	<div className={className}>
		<Seg
			label="语言"
			value={language()}
			items={LANGUAGES.map(({ value, label, short }) => [
				value,
				<span key={value} lang={value} title={label}>
					<span aria-hidden="true">{short}</span>
					<span className="sr-only">{label}</span>
				</span>,
			])}
			onChange={switchLanguage}
		/>
	</div>
);
