const {
  Client, GatewayIntentBits, Events, REST, Routes, ModalBuilder,
  TextInputBuilder, TextInputStyle, ActionRowBuilder, ContainerBuilder,
  TextDisplayBuilder, SeparatorBuilder, ButtonBuilder, ButtonStyle
} = require("discord.js");
const config = require("./config");
const { load, save, clean } = require("./utils");
const commands = [
  require("./commands/giveaway"),
  require("./commands/set-role"),
  require("./commands/find")
];
const data = load();
const drafts = new Map();

function access(i) {
  if (i.user.id === config.buyerId) return true;
  const role = data.settings[i.guildId] && data.settings[i.guildId].roleId;
  return !!role && i.member && i.member.roles.cache.has(role);
}
function form(id, second) {
  const values = second ? [
    ["description", "Description", "Clique sur le bouton 🎉 pour participer !", 2],
    ["color", "Couleur hexadécimale", "#5865F2", 1],
    ["footer", "Petit texte en bas", "Bonne chance à tous !", 1],
    ["host", "Nom de l'organisateur", "L'équipe", 1],
    ["winnerMessage", "Message après le tirage", "GG {winners} !", 2]
  ] : [
    ["prize", "Tu fais gagner quoi ?", "x2 Nitro Boost", 1],
    ["winners", "Combien de gagnants ?", "2", 1],
    ["duration", "Durée en minutes", "60", 1],
    ["buttonLabel", "Texte du bouton", "Participer", 1],
    ["buttonEmoji", "Emoji du bouton", "🎉", 1]
  ];
  const modal = new ModalBuilder().setCustomId(id).setTitle(second ? "Derniers réglages" : "Nouveau giveaway");
  for (const [customId, label, placeholder, style] of values) {
    modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId(customId).setLabel(label)
        .setPlaceholder(placeholder).setStyle(style).setRequired(false)
    ));
  }
  return modal;
}
function panel() {
  return new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      "## Giveaway\nClique sur **Configurer** et remplis les deux petites étapes."
    ))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      "**Gain**\nNone\n**Durée**\n10 heures\n**Salon**\nAucun\n**Emoji**\n🎉\n**Texte du bouton**\nAucun\n**Couleur du bouton**\n⚪\n**Nombre de gagnants**\n1\n**Présence en voc obligatoire**\n❌\n**Rôles requis**\nAucun\n**Rôles interdits**\nAucun\n**Serveurs requis**\nAucun\n**Gagnants imposés**\nAucun"
    ))
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId("configure").setLabel("Configurer").setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId("cancel").setLabel("Annuler").setStyle(ButtonStyle.Secondary)
    ));
}
function card(g, count) {
  const time = g.ended ? "terminé" : `dans ${Math.max(1, Math.ceil((g.endsAt - Date.now()) / 60000))} minutes`;
  return new ContainerBuilder()
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Giveaway: ${g.prize}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(
      `> ${g.description}\n> **Nombre de gagnants :** ${g.winners}`
    ))
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(`> **Fin du giveaway :**\n> ${time}`))
    .addSeparatorComponents(new SeparatorBuilder())
    .addActionRowComponents(new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`join:${g.id}`).setLabel(`${g.buttonEmoji} ${g.buttonLabel} ${count}`).setStyle(ButtonStyle.Secondary)
    ))
    ;
}
async function create(i) {
  const get = (id) => i.fields.getTextInputValue(id);
  if (i.customId === "details1") {
    const first = {};
    for (const id of ["prize", "winners", "duration", "buttonLabel", "buttonEmoji"]) first[id] = get(id);
    drafts.set(i.user.id, first);
    return i.reply({
      content: "Première partie terminée. Clique sur le bouton pour continuer.",
      components: [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId("continue").setLabel("Continuer").setStyle(ButtonStyle.Primary)
      )],
      ephemeral: true
    });
  }
  const first = drafts.get(i.user.id) || {};
  drafts.delete(i.user.id);
  const minutes = Math.min(10080, Math.max(1, parseInt(first.duration, 10) || 60));
  const g = {
    id: `${i.guildId}-${Date.now()}`, guildId: i.guildId, channelId: i.channelId,
    prize: clean(first.prize, "Giveaway", 100), winners: Math.min(20, Math.max(1, parseInt(first.winners, 10) || 1)),
    duration: minutes, buttonLabel: clean(first.buttonLabel, "Participer", 50),
    buttonEmoji: clean(first.buttonEmoji, "🎉", 10), description: clean(get("description"), "Clique sur le bouton pour participer !", 900),
    color: /^#[0-9a-f]{6}$/i.test(get("color")) ? get("color") : "#5865F2",
    footer: clean(get("footer"), "Bonne chance à tous !", 150), host: clean(get("host"), i.user.username, 80),
    winnerMessage: clean(get("winnerMessage"), "Félicitations {winners} !", 400),
    participants: [], endsAt: Date.now() + minutes * 60000, ended: false
  };
  data.giveaways.push(g);
  const message = await i.channel.send({ components: [card(g, 0)], flags: 32768 });
  g.messageId = message.id;
  save(data);
  return i.reply({ content: "C'est en ligne, bonne chance à tout le monde !", ephemeral: true });
}
async function finish(client, g) {
  if (g.ended || g.endsAt > Date.now()) return;
  g.ended = true;
  const winners = [...g.participants].sort(() => Math.random() - .5).slice(0, g.winners);
  const text = winners.length ? winners.map((id) => `<@${id}>`).join(", ") : "personne, il n'y avait pas de participant";
  const channel = await client.channels.fetch(g.channelId).catch(() => null);
  if (channel && channel.isTextBased()) await channel.send(g.winnerMessage.replace("{winners}", text));
  save(data);
}
async function onInteraction(i, client) {
  if (i.isChatInputCommand()) {
    if (!i.guildId) return i.reply({ content: "Utilise cette commande dans un serveur.", ephemeral: true });
    if (i.commandName === "giveaway") {
      if (!access(i)) return i.reply({ content: "Tu n'as pas le rôle autorisé.", ephemeral: true });
      return i.reply({ components: [panel()], flags: 32768 });
    }
    if (i.commandName === "set-role") {
      if (i.user.id !== config.buyerId) return i.reply({ content: "Seul le buyer peut changer ça.", ephemeral: true });
      const role = i.options.getRole("role", true);
      data.settings[i.guildId] = { roleId: role.id }; save(data);
      return i.reply({ content: `C'est bon, <@&${role.id}> peut utiliser le bot.`, ephemeral: true });
    }
    if (i.commandName === "find") {
      const user = i.options.getUser("user", true);
      const member = await i.guild.members.fetch(user.id).catch(() => null);
      const voice = member && member.voice.channel ? `<#${member.voice.channel.id}>` : "pas en vocal";
      const custom = member && member.presence && member.presence.activities.find((a) => a.type === 4);
      const status = custom && (custom.state || custom.name) || "aucun statut personnalisé";
      return i.reply({ components: [new ContainerBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${user.username}`))
        .addSeparatorComponents(new SeparatorBuilder())
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(`**Vocal :** ${voice}\n**Statut perso :** ${status}`))], flags: 32768 });
    }
  }
  if (i.isButton()) {
    if (i.customId === "configure") return i.showModal(form("details1", false));
    if (i.customId === "continue") return i.showModal(form("details2", true));
    if (i.customId === "cancel") return i.update({ content: "Ok, j'ai annulé.", components: [] });
    if (i.customId.startsWith("join:")) {
      const g = data.giveaways.find((x) => x.id === i.customId.slice(5));
      if (!g || g.ended) return i.reply({ content: "Trop tard, ce giveaway est fini.", ephemeral: true });
      if (g.participants.includes(i.user.id)) return i.reply({ content: "Tu participes déjà !", ephemeral: true });
      g.participants.push(i.user.id); save(data);
      return i.update({ components: [card(g, g.participants.length)] });
    }
  }
  if (i.isModalSubmit() && ["details1", "details2"].includes(i.customId)) return create(i);
}
async function main() {
  if (!config.token) throw new Error("DISCORD_BOT_TOKEN manque dans .env");
  const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildPresences] });
  client.once(Events.ClientReady, async (bot) => {
    await new REST({ version: "10" }).setToken(config.token).put(Routes.applicationCommands(bot.user.id), { body: commands });
    console.log(`Connecté en tant que ${bot.user.tag}`);
  });
  client.on(Events.InteractionCreate, (i) => onInteraction(i, client).catch(console.error));
  setInterval(() => data.giveaways.forEach((g) => finish(client, g)), 15000);
  await client.login(config.token);
}
main().catch(console.error);