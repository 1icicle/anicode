import appIconUrl from "../../../desktop-rust/brand/anicode.png";

export function T3AppIcon(props: { readonly className?: string }) {
  return <img src={appIconUrl} alt="" className={props.className} />;
}
