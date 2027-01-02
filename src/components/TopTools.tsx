"use client";

import { createTheme } from "@azrodorza/inkrr";
import { HomeLink, ThemeToggle } from "@azrodorza/inkrr/react";
import { APP_STORAGE_KEY } from "@/lib/app";

const theme = createTheme(APP_STORAGE_KEY);

/**
 * Header tools, top right. The interface is in French only, so there is no
 * language button: light/dark alone, after the home button when the instance
 * has a start page (`home`, given on signed-in pages only).
 */
export function TopTools({ home }: { home?: string | null }) {
  return (
    <div className="top-tools">
      {home ? <HomeLink href={home} lang="fr" /> : null}
      <ThemeToggle theme={theme} lang="fr" />
    </div>
  );
}
