# Store the initial ZDOTDIR value
TERMOVE_ZDOTDIR="$ZDOTDIR"

# Source the original zshenv
[ -f ~/.zshenv ] && source ~/.zshenv

# Detect if ZDOTDIR has changed
if [ "$ZDOTDIR" != "$TERMOVE_ZDOTDIR" ]; then
  # If changed, manually source your custom zshrc from the original TERMOVE_ZDOTDIR
  [ -f "$TERMOVE_ZDOTDIR/.zshrc" ] && source "$TERMOVE_ZDOTDIR/.zshrc"
fi