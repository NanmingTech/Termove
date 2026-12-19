// SPDX-License-Identifier: Apache-2.0

import Logo from "@/app/asset/logo.svg";

export const StoreHome = "about:blank#termove";

export function webHomepage(url: string, publisher?: string) {
    return publisher && url === "https://termove.nanmingtech.com/" ? StoreHome : url;
}

export function StoreStartPage({ publisher, chinese }: { publisher: string; chinese: boolean }) {
    const website = chinese ? "https://termove.nanmingtech.com/zh" : "https://termove.nanmingtech.com/";
    return (
        <section className="absolute inset-0 overflow-auto bg-panel p-4 text-sm leading-5 select-text">
            <div className="mx-auto flex max-w-md flex-col gap-3">
                <header className="flex items-center gap-3">
                    <Logo className="size-9 shrink-0" />
                    <div>
                        <h2 className="text-base font-semibold">Termove</h2>
                        <p className="text-accent">{chinese ? "Microsoft Store 版" : "Microsoft Store edition"}</p>
                    </div>
                </header>
                <p>
                    {chinese
                        ? `此版本由个人开发者 ${publisher} 发布，通过 Microsoft Store 更新。`
                        : `Individual developer ${publisher} publishes this edition. Updates come from Microsoft Store.`}
                </p>
                <p className="text-secondary">
                    {chinese
                        ? "南溟科技发布的官网版单独安装，使用独立的工作区和设置。"
                        : "Nanming Tech publishes the separate website edition, which has its own workspaces and settings."}
                </p>
                <nav className="flex flex-wrap gap-x-4 gap-y-2 text-accent">
                    <a className="cursor-pointer hover:underline" href={website + "#downloads"} target="_blank" rel="noopener">
                        {chinese ? "官网下载" : "Website downloads"}
                    </a>
                    <a className="cursor-pointer hover:underline" href={website + "#privacy"} target="_blank" rel="noopener">
                        {chinese ? "隐私政策" : "Privacy policy"}
                    </a>
                </nav>
            </div>
        </section>
    );
}
