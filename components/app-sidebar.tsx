"use client"

import * as React from "react"
import { useQuery } from "convex/react"
import { usePathname } from "next/navigation"
import { api } from "@/convex/_generated/api"
import { NavUser } from "@/components/nav-user"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { TrendingUp, BarChart2, Wallet, ListOrdered, Inbox } from "lucide-react"
import { CSPX_ROUTE, SPENDING_ROUTES, isActiveRoute } from "@/lib/spending/nav"

const SPENDING_ICONS = {
  "/dashboard/spending": Wallet,
  "/dashboard/spending/transactions": ListOrdered,
  "/dashboard/spending/import": Inbox,
} as const

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const viewer = useQuery(api.users.viewer)
  const pathname = usePathname()

  const user = {
    name: viewer?.name ?? "User",
    email: viewer?.email ?? "",
    avatar: viewer?.image ?? "",
  }

  return (
    <Sidebar collapsible="icon" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              className="data-[slot=sidebar-menu-button]:p-1.5!"
            >
              <div className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
                <TrendingUp className="size-4!" />
              </div>
              <span className="text-base font-semibold">Qian Inc.</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  tooltip={CSPX_ROUTE.title}
                  isActive={isActiveRoute(pathname, CSPX_ROUTE.href)}
                  render={<a href={CSPX_ROUTE.href} />}
                >
                  <BarChart2 />
                  <span>{CSPX_ROUTE.title}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        <SidebarGroup>
          <SidebarGroupLabel>Statements</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {SPENDING_ROUTES.map(({ title, href }) => {
                const Icon = SPENDING_ICONS[href]
                return (
                  <SidebarMenuItem key={href}>
                    <SidebarMenuButton
                      tooltip={title}
                      isActive={isActiveRoute(pathname, href)}
                      render={<a href={href} />}
                    >
                      <Icon />
                      <span>{title}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <NavUser user={user} />
      </SidebarFooter>
    </Sidebar>
  )
}
