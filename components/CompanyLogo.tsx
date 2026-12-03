"use client";

import { useState } from "react";
import Image from "next/image";
import { Building2 } from "lucide-react";

export default function CompanyLogo({ logoUrl, size = 38, className }: {
  logoUrl?: string;
  size?: number;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const src = logoUrl !== failedUrl ? logoUrl : undefined;
  return (
    <span className={className} data-logo-state={src ? "image" : "fallback"} aria-hidden="true">
      {src ? <Image key={src} src={src} alt="" width={size} height={size} onError={() => setFailedUrl(src)} />
        : <Building2 size={16} strokeWidth={1.5} />}
    </span>
  );
}
