import { FooterOrnament } from "@features/seasonal-decor/ui/ornaments";
import { formatDate, SITE_TIME_ZONE } from "@shared/lib/date";
import { SiteFooter } from "@shared/ui/site-footer";
import { useSiteInfo } from "./use-site-info";

const Footer = () => {
	const { tagline = "一花一叶，皆成文章。", ...site } = useSiteInfo();
	return (
		<SiteFooter
			{...site}
			tagline={tagline}
			year={Number.parseInt(formatDate(new Date(), "iso-date", "", SITE_TIME_ZONE), 10)}
			ornament={<FooterOrnament />}
		/>
	);
};

export default Footer;
