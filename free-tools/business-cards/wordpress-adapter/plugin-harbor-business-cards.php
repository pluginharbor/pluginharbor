<?php
/**
 * Plugin Name: Plugin Harbor — Business Cards
 * Description: Let your customers design clean, on-brand business cards right inside WordPress. All design logic lives in the Plugin Harbor core service; this plugin is a thin embed.
 * Version: 0.1.0-demo
 * Author: Plugin Harbor
 * License: GPLv2 or later
 * Text Domain: plugin-harbor-business-cards
 */

if (!defined('ABSPATH')) exit;

define('PHBC_CORE_URL_OPTION', 'phbc_core_url');

function phbc_core_url() {
    return rtrim(get_option(PHBC_CORE_URL_OPTION, 'http://localhost:8087'), '/');
}

function phbc_core_reachable() {
    $resp = wp_remote_get(phbc_core_url() . '/api/health', array('timeout' => 5));
    if (is_wp_error($resp)) return false;
    $data = json_decode(wp_remote_retrieve_body($resp), true);
    return !empty($data['ok']);
}

// Shortcode: [harbor_business_cards] — embeds the card designer.
function phbc_shortcode($atts) {
    $core = esc_url(phbc_core_url());
    return '<div class="phbc-embed" style="min-height:640px">'
        . '<iframe src="' . $core . '/" style="width:100%;height:820px;border:1px solid #e5e7eb;border-radius:10px" title="Business card designer"></iframe>'
        . '<p style="font-size:12px;color:#6b7280">Cards are designed in Plugin Harbor Business Cards. Print-ready export: 3.5 × 2 in trim, 0.125 in bleed.</p>'
        . '</div>';
}
add_shortcode('harbor_business_cards', 'phbc_shortcode');

// Admin settings page: core URL only. No card logic lives in WordPress.
function phbc_admin_menu() {
    add_options_page('Plugin Harbor Business Cards', 'Harbor Business Cards', 'manage_options', 'phbc-settings', 'phbc_settings_page');
}
add_action('admin_menu', 'phbc_admin_menu');

function phbc_settings_page() {
    if (!current_user_can('manage_options')) return;
    if (isset($_POST['phbc_core_url']) && check_admin_referer('phbc_save_settings')) {
        update_option(PHBC_CORE_URL_OPTION, sanitize_text_field(wp_unslash($_POST['phbc_core_url'])));
        echo '<div class="notice notice-success"><p>Settings saved.</p></div>';
    }
    $url = esc_attr(phbc_core_url());
    $status = phbc_core_reachable()
        ? '<span style="color:green">Core reachable.</span>'
        : '<span style="color:#b42318">Core NOT reachable — start the core service (node server.js) and check the URL.</span>';
    ?>
    <div class="wrap">
        <h1>Plugin Harbor — Business Cards</h1>
        <p><?php echo $status; ?></p>
        <form method="post">
            <?php wp_nonce_field('phbc_save_settings'); ?>
            <table class="form-table">
                <tr>
                    <th scope="row"><label for="phbc_core_url">Core service URL</label></th>
                    <td><input type="url" id="phbc_core_url" name="phbc_core_url" value="<?php echo $url; ?>" class="regular-text">
                    <p class="description">Where the Business Cards core runs. Use <code>[harbor_business_cards]</code> on any page to embed the designer.</p></td>
                </tr>
            </table>
            <?php submit_button('Save settings'); ?>
        </form>
    </div>
    <?php
}
