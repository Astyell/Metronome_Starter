// Surcharges d'environnement (chargé avant les modules).
// Vide par défaut. L'image Docker remplace ce fichier par :
//   window.__ENV = { apiBase: "/pokeapi" };
window.__ENV = {
  peerOptions: {
    config: {
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        {
          urls: [
            "turn:relay1.expressturn.com:3478?transport=udp",
            "turn:relay1.expressturn.com:3478?transport=tcp",
            "turns:relay1.expressturn.com:443?transport=tcp",
          ],
          username: "000000002112183912",
          credential: "25v8gT8pkNLs/1+wvUUrawz3PXw=",
        },
      ],
    },
  },
};
