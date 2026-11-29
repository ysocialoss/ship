// Media queries as useSyncExternalStore sources, shared by the app shell and the sign-in page.
function mediaPreference(query: MediaQueryList) {
  return {
    subscribe(onChange: () => void) {
      query.addEventListener('change', onChange)
      return () => query.removeEventListener('change', onChange)
    },
    getSnapshot: () => query.matches,
  }
}

export const darkPreference = mediaPreference(window.matchMedia('(prefers-color-scheme: dark)'))
export const desktopLayout = mediaPreference(window.matchMedia('(min-width: 768px)'))
