"use client";

import { useState, type CSSProperties } from "react";
import Image from "next/image";
import { Building2 } from "lucide-react";
import { companyLogoSrc } from "@/lib/company-logos";
import styles from "./company-logo.module.css";

export default function CompanyLogo({ logoKey, size = 38, className }: {
  logoKey?: string | null;
  size?: number;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const logoUrl = companyLogoSrc(logoKey);
  const src = logoUrl !== failedUrl ? logoUrl : undefined;
  const classes = className ? `${styles.logo} ${className}` : styles.logo;
  return (
    <span className={classes} style={{ "--logo-base-size": `${size}px` } as CSSProperties}
      data-logo-state={src ? "image" : "fallback"} aria-hidden="true">
      {src ? <Image key={src} src={src} alt="" width={size} height={size} onError={() => setFailedUrl(src)} />
        : <Building2 size={16} strokeWidth={1.5} />}
    </span>
  );
}
