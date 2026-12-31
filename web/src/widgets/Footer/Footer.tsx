import { FooterOrnament } from "@features/seasonal-decor/ui/ornaments";
import { SiteFooter } from "@shared/ui/site-footer";
import { useSiteInfo } from "./use-site-info";

const Footer = () => {
	const { tagline = "一花一叶，皆成文章。", ...site } = useSiteInfo();
	return (
		<SiteFooter
			{...site}
			tagline={tagline}
			year={new Date().getFullYear()}
			ornament={<FooterOrnament />}
		/>
	);
};

export default Footer;
