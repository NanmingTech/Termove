// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { lazy } from "react";

const DesktopDiagnostics = lazy(() =>
    import("./desktop-diagnostics").then((m) => ({ default: m.DesktopDiagnostics }))
);
const NewInstallOnboardingModal = lazy(() =>
    import("@/app/onboarding/onboarding").then((m) => ({ default: m.NewInstallOnboardingModal }))
);
const UpgradeOnboardingModal = lazy(() =>
    import("@/app/onboarding/onboarding-upgrade").then((m) => ({ default: m.UpgradeOnboardingModal }))
);
const UpgradeOnboardingPatch = lazy(() =>
    import("@/app/onboarding/onboarding-upgrade-patch").then((m) => ({ default: m.UpgradeOnboardingPatch }))
);
const UserInputModal = lazy(() => import("./userinputmodal").then((m) => ({ default: m.UserInputModal })));
const AboutModal = lazy(() => import("./about").then((m) => ({ default: m.AboutModal })));
const MessageModal = lazy(() => import("@/app/modals/messagemodal").then((m) => ({ default: m.MessageModal })));
const PublishAppModal = lazy(() =>
    import("@/builder/builder-apppanel").then((m) => ({ default: m.PublishAppModal }))
);
const RenameFileModal = lazy(() =>
    import("@/builder/tabs/builder-filestab").then((m) => ({ default: m.RenameFileModal }))
);
const DeleteFileModal = lazy(() =>
    import("@/builder/tabs/builder-filestab").then((m) => ({ default: m.DeleteFileModal }))
);
const SetSecretDialog = lazy(() =>
    import("@/builder/tabs/builder-secrettab").then((m) => ({ default: m.SetSecretDialog }))
);

const modalRegistry: { [key: string]: React.ComponentType<any> } = {
    DesktopDiagnostics,
    NewInstallOnboardingModal,
    UpgradeOnboardingModal,
    UpgradeOnboardingPatch,
    UserInputModal,
    AboutModal,
    MessageModal,
    PublishAppModal,
    RenameFileModal,
    DeleteFileModal,
    SetSecretDialog,
};

export const getModalComponent = (key: string): React.ComponentType<any> | undefined => {
    return modalRegistry[key];
};
