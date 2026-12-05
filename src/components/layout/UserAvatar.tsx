"use client";

import { User } from "@/types";

export default function UserAvatar({ user, className = "" }: { user: User; className?: string }) {
  const image = user.profilePhotoUpdatedAt
    ? `/api/profile?v=${encodeURIComponent(user.profilePhotoUpdatedAt)}`
    : undefined;
  return <span className={`grid shrink-0 place-items-center overflow-hidden rounded-full bg-mint text-sm font-bold text-forest ${className}`}>
    {image
      ? <img src={image} alt="" className="h-full w-full object-cover"/>
      : user.fullName.slice(0, 1).toUpperCase()}
  </span>;
}
