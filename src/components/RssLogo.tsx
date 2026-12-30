import Image from "next/image";

export function RssLogo({ size = 48 }: { size?: number }) {
  return (
    <Image
      className="rss-logo"
      src="/rss-mark.png"
      width={size}
      height={size}
      alt="RSS"
      priority
    />
  );
}
