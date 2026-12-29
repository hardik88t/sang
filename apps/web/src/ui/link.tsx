import { type AnchorHTMLAttributes, type ComponentType, createContext, type Ref, useContext } from 'react';

export type LinkProps = AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; ref?: Ref<HTMLAnchorElement> };

const PlainLink = ({ href, ...rest }: LinkProps) => <a href={href} {...rest} />;
const LinkContext = createContext<ComponentType<LinkProps>>(PlainLink);

/** The app gives the router's link here once. The ui folder itself knows no router. */
export const LinkProvider = LinkContext.Provider;

export function Link(props: LinkProps) {
  const Out = useContext(LinkContext);
  return <Out {...props} />;
}
