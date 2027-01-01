"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function WorkerRefresh() {
  const router = useRouter();
  useEffect(()=>{
    const timer = setInterval(()=>{
      if (!document.hidden) router.refresh();
    }, 8500);
    return ()=>clearInterval(timer);
  },[router]);
  return null;
}
