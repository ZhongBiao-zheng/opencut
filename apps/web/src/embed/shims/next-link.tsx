import React from "react";
import { useRouter } from "./next-navigation";

export interface LinkProps
	extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
	href: string;
	prefetch?: boolean;
	replace?: boolean;
	scroll?: boolean;
}

const Link = React.forwardRef<HTMLAnchorElement, LinkProps>(
	({ href, onClick, replace, prefetch: _prefetch, scroll: _scroll, children, ...rest }, ref) => {
		const router = useRouter();
		const isExternal =
			/^(https?:|mailto:|tel:)/.test(href) || rest.target === "_blank";

		const handleClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
			onClick?.(event);
			if (event.defaultPrevented || isExternal) return;
			event.preventDefault();
			if (replace) {
				router.replace(href);
			} else {
				router.push(href);
			}
		};

		return (
			<a ref={ref} href={href} onClick={handleClick} {...rest}>
				{children}
			</a>
		);
	},
);

Link.displayName = "Link";

export default Link;
