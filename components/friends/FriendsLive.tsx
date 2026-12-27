"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { goLive } from "@/lib/friends/live";
import { useLobby } from "@/lib/friends/lobby";
import { useMenu } from "../Menu";
import { Notices } from "./Notices";

/** Живёт на всём сайте: держит соединение, показывает вызовы и открывает начавшуюся партию. */
export default function FriendsLive() {
  const router = useRouter();
  const path = usePathname();
  const here = path.startsWith("/friends");
  const game = useLobby((state) => state.playing?.id);

  useEffect(goLive, []);
  // Только в миг начала партии: потом игрок может сам уйти на другую страницу.
  useEffect(() => {
    if (!game) return;
    useMenu.setState({ open: false });
    if (!location.pathname.includes("/friends")) router.push("/friends");
  }, [game, router]);

  return <Notices here={here} />;
}
