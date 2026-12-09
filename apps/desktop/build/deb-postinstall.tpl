#!/bin/bash

if type update-alternatives 2>/dev/null >&1; then
    # Remove previous link if it doesn't use update-alternatives
    if [ -L '/usr/bin/termove' -a -e '/usr/bin/termove' -a "`readlink '/usr/bin/termove'`" != '/etc/alternatives/termove' ]; then
        rm -f '/usr/bin/termove'
    fi
    update-alternatives --install '/usr/bin/termove' 'termove' '/opt/Termove/termove' 100 || ln -sf '/opt/Termove/termove' '/usr/bin/termove'
else
    ln -sf '/opt/Termove/termove' '/usr/bin/termove'
fi

chmod 4755 '/opt/Termove/chrome-sandbox' || true

if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime || true
fi

if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
fi
