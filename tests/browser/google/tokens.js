// Stands in for Google's script that asks a person for a token.
window.google = {
  ...window.google,
  accounts: {
    oauth2: {
      initTokenClient: ({ callback, error_callback, ...options }) => ({
        requestAccessToken: async () => {
          // A browser opens a window only right after a click.
          if (!navigator.userActivation.isActive) {
            error_callback({ type: "popup_failed_to_open" });
            return;
          }
          const email = await window.playedLogin(options);
          if (email === null) {
            error_callback({ type: "popup_closed" });
            return;
          }
          callback({
            access_token: `token-of-${email}`,
            expires_in: 3599,
            scope: options.scope,
          });
        },
      }),
      hasGrantedAllScopes: (answer, ...scopes) =>
        scopes.every((scope) => answer.scope.split(" ").includes(scope)),
    },
  },
};
