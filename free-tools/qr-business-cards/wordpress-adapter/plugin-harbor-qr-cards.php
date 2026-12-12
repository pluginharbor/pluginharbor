<?php
/**
 * Plugin Name:       Plugin Harbor — QR Digital Business Cards (Adapter)
 * Plugin URI:        https://pluginharbor.example (placeholder — not live)
 * Description:       Thin WordPress adapter for the Plugin Harbor QR Cards core.
 *                    All card logic, QR encoding and scan counting lives in
 *                    the standalone core service; this plugin only renders
 *                    a card's QR code and link. Requires the core running.
 * Version:           0.1.0
 * Requires at least: 6.0
 * Requires PHP:      8.0
 * Author:            Plugin Harbor
 * License:           GPLv2 or later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       plugin-harbor-qr-cards
 */

if (!defined('ABSPATH')) exit;

define('PHQ_VERSION', '0.1.0');
define('PHQ_OPTION', 'phq_settings');

/** Default settings — core URL points at the standalone service. */
function phq_defaults() {
    return array(
        'core_url' => 'http://localhost:8089',
        'api_key'  => '', // set in Settings > Plugin Harbor QR Cards (reserved for later)
    );
}

function phq_get_settings() {
    return wp_parse_args(get_option(PHQ_OPTION, array()), phq_defaults());
}

/**
 * Shortcode: [harbor_qr_card code="AB12CD34"] — renders the card's QR code
 * (from the core), the person's name, and a link to their digital card.
 * The QR image is served by the core, so it always matches the live card.
 */
add_shortcode('harbor_qr_card', function ($atts) {
    $atts = shortcode_atts(array('code' => ''), $atts, 'harbor_qr_card');
    $code = sanitize_text_field($atts['code']);
    if ($code === '') return '<p>Plugin Harbor QR Card: add a code, e.g. [harbor_qr_card code="AB12CD34"].</p>';
    $s = phq_get_settings();
    $core = esc_url_raw(trailingslashit($s['core_url']));
    $card = json_decode(wp_remote_retrieve_body(wp_remote_get($core . 'api/cards/' . rawurlencode($code))), true);
    if (empty($card) || empty($card['name'])) {
        return '<p>Plugin Harbor QR Card: no card found for code ' . esc_html($code) . '.</p>';
    }
    $qr = esc_url($core . 'api/cards/' . rawurlencode($code) . '/qr.svg');
    $link = esc_url($card['shareUrl']);
    return '<div class="phq-card" style="text-align:center;max-width:280px;margin:0 auto">'
        . '<img src="' . $qr . '" alt="QR code for ' . esc_attr($card['name']) . '" width="220" height="220">'
        . '<p><strong>' . esc_html($card['name']) . '</strong>'
        . (!empty($card['title']) ? '<br>' . esc_html($card['title']) : '') . '</p>'
        . '<p><a href="' . $link . '">View my digital card</a> · Scan the code to meet me.</p>'
        . '</div>';
});

/** Admin settings page. */
add_action('admin_menu', function () {
    add_options_page(
        'Plugin Harbor QR Cards',
        'Plugin Harbor QR Cards',
        'manage_options',
        'plugin-harbor-qr-cards',
        'phq_settings_page'
    );
});

add_action('admin_init', function () {
    register_setting('phq_settings_group', PHQ_OPTION, array(
        'sanitize_callback' => function ($input) {
            return array(
                'core_url' => esc_url_raw($input['core_url'] ?? ''),
                'api_key'  => sanitize_text_field($input['api_key'] ?? ''),
            );
        },
    ));
});

function phq_settings_page() {
    $s = phq_get_settings();
    $check = wp_remote_get(trailingslashit($s['core_url']) . 'api/health', array('timeout' => 5));
    $ok = !is_wp_error($check) && wp_remote_retrieve_response_code($check) === 200;
    echo '<div class="wrap"><h1>Plugin Harbor — QR Digital Business Cards</h1>';
    echo $ok
        ? '<p><strong>Core is reachable.</strong> Cards and QR codes are served live from the core.</p>'
        : '<p><strong>Core is NOT reachable at ' . esc_html($s['core_url']) . '.</strong> Start the core service (node server.js in the plugin folder) and check the URL.</p>';
    echo '<form method="post" action="options.php">';
    settings_fields('phq_settings_group');
    echo '<table class="form-table"><tr><th scope="row"><label for="phq-core">Core URL</label></th>'
        . '<td><input id="phq-core" type="url" name="' . esc_attr(PHQ_OPTION) . '[core_url]" value="' . esc_attr($s['core_url']) . '" class="regular-text"></td></tr>'
        . '<tr><th scope="row"><label for="phq-key">API key</label></th>'
        . '<td><input id="phq-key" type="text" name="' . esc_attr(PHQ_OPTION) . '[api_key]" value="' . esc_attr($s['api_key']) . '" class="regular-text">'
        . '<p class="description">Reserved — the core does not enforce keys yet.</p></td></tr></table>';
    submit_button();
    echo '</form><p>Use the shortcode <code>[harbor_qr_card code="AB12CD34"]</code> on any page or post.</p></div>';
}
