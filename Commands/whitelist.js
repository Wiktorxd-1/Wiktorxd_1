const { SlashCommandBuilder } = require('discord.js');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

const ALLOWED_USERS = new Set([
    '1454529346659156013',
    '1304146017310081025',
    '974342653745442848',
    '697047593334603837',
]);

const LOG_TXT_PATH = path.join(__dirname, '..', 'Data', 'whitelist_log.txt');
const LOG_JSON_PATH = path.join(__dirname, '..', 'Data', 'whitelist_log.json');

function addWhitelistViaApi({ username, password, timeoutMs = 8000 }) {
    return new Promise((resolve, reject) => {
        const payload = JSON.stringify({ username });
        const req = http.request(
            {
                host: '172.18.0.1',
                port: 25576,
                path: '/whitelist',
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(payload),
                    'Authorization': `Bearer ${password}`,
                },
                timeout: timeoutMs,
            },
            (res) => {
                let raw = '';
                res.setEncoding('utf8');
                res.on('data', (chunk) => { raw += chunk; });
                res.on('end', () => {
                    try {
                        const data = JSON.parse(raw || '{}');
                        if (res.statusCode >= 200 && res.statusCode < 300 && data.ok) {
                            resolve(data.message || 'Added to whitelist');
                        } else {
                            reject(new Error(data.error || `HTTP ${res.statusCode}`));
                        }
                    } catch (err) {
                        reject(err);
                    }
                });
            }
        );
        req.on('timeout', () => {
            req.destroy(new Error('Whitelist API timed out'));
        });
        req.on('error', reject);
        req.write(payload);
        req.end();
    });
}

function appendWhitelistLog(entry) {
    fs.mkdirSync(path.dirname(LOG_TXT_PATH), { recursive: true });
    const line = `[${entry.timestamp}] ${entry.addedByTag} (${entry.addedById}) added "${entry.username}" -> ${entry.response}\n`;
    fs.appendFileSync(LOG_TXT_PATH, line, 'utf8');

    let list = [];
    try {
        if (fs.existsSync(LOG_JSON_PATH)) {
            list = JSON.parse(fs.readFileSync(LOG_JSON_PATH, 'utf8') || '[]');
            if (!Array.isArray(list)) list = [];
        }
    } catch {
        list = [];
    }
    list.push(entry);
    fs.writeFileSync(LOG_JSON_PATH, JSON.stringify(list, null, 2), 'utf8');
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('whitelist')
        .setDescription('dodaj ludzi na Mc server')
        .setIntegrationTypes([0, 1])
        .setContexts([0, 1, 2])
        .addStringOption(option =>
            option
                .setName('username')
                .setDescription('nazwa użytkownika kogo dodajesz')
                .setRequired(true)
        ),

    async execute(interaction) {
        if (!ALLOWED_USERS.has(interaction.user.id)) {
            return interaction.reply({
                content: 'Nie masz dostępu do tej komendy.',
                ephemeral: true,
            });
        }

        const username = interaction.options.getString('username', true).trim();
        if (!/^[a-zA-Z0-9_.]{1,17}$/.test(username)) {
            return interaction.reply({
                content: 'Nieprawidłowa nazwa użytkownika Minecraft.',
                ephemeral: true,
            });
        }

        const password = process.env.MC2_RCON_PASSWORD;
        if (!password) {
            return interaction.reply({
                content: 'Błąd konfiguracji whitelisty (brak hasła).',
                ephemeral: true,
            });
        }

        await interaction.deferReply({ ephemeral: true });

        try {
            const response = await addWhitelistViaApi({ username, password });

            appendWhitelistLog({
                timestamp: new Date().toISOString(),
                addedById: interaction.user.id,
                addedByTag: interaction.user.tag || interaction.user.username,
                username,
                response: response || 'OK',
                guildId: interaction.guildId || null,
                channelId: interaction.channelId || null,
            });

            await interaction.editReply({
                content: `✅ **${username}** — \`${response || 'Dodano do whitelisty'}\``,
            });
        } catch (err) {
            console.error('[whitelist] error:', err);
            await interaction.editReply({
                content: `❌ Nie udało się dodać **${username}**: \`${err.message}\``,
            });
        }
    },
};
