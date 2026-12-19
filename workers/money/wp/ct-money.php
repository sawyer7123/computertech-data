<?php
/**
 * Plugin Name: ComputerTech Affiliate Money
 * Description: Records anonymous ThirstyAffiliates clicks and adds supported page tags.
 * Rollback: Delete this file from wp-content/mu-plugins/.
 */

defined('ABSPATH') || exit;

if (!defined('CT_MONEY_URL') || !defined('CT_MONEY_KEY') ||
    !is_string(CT_MONEY_URL) || !is_string(CT_MONEY_KEY) ||
    !CT_MONEY_KEY || !preg_match('~^https://[^/?#]+/?$~i', CT_MONEY_URL)) {
    return;
}

function ct_money_referrer_path() {
    $ref = wp_get_referer();
    if (!$ref) {
        $ref = isset($_SERVER['HTTP_REFERER']) && is_string($_SERVER['HTTP_REFERER'])
            ? wp_unslash($_SERVER['HTTP_REFERER']) : '';
    }
    $parts = is_string($ref) ? wp_parse_url($ref) : false;
    if (!$parts || !in_array(strtolower($parts['scheme'] ?? ''), array('http', 'https'), true) ||
        !in_array(strtolower($parts['host'] ?? ''), array('computertech.co', 'www.computertech.co'), true)) {
        return '/(external)';
    }
    $path = $parts['path'] ?? '/';
    return substr('/' . ltrim($path, '/'), 0, 200);
}

function ct_money_link_slug($link) {
    if (!is_object($link) || !is_callable(array($link, 'get_prop'))) {
        return '';
    }
    $slug = $link->get_prop('slug');
    return is_string($slug) && preg_match('/^[a-z0-9-]{1,60}$/D', $slug) ? $slug : '';
}

function ct_money_track_redirect($link, $redirect_url, $redirect_type) {
    try {
        $slug = ct_money_link_slug($link);
        if (!$slug) {
            return;
        }
        $ua = is_string($_SERVER['HTTP_USER_AGENT'] ?? null) ? $_SERVER['HTTP_USER_AGENT'] : '';
        $bot = trim($ua) === '' ||
            preg_match('/bot|crawl|spider|slurp|bing|preview|fetch|curl|wget|python|headless|lighthouse/i', $ua);
        $placement = isset($_GET['p']) && is_string($_GET['p'])
            ? substr(sanitize_key(wp_unslash($_GET['p'])), 0, 80) : '';
        $country = $_SERVER['HTTP_CF_IPCOUNTRY'] ?? null;
        if (!is_string($country) || !preg_match('/^[A-Z]{2}$/D', $country)) {
            $country = null;
        }
        $body = wp_json_encode(array(
            'slug' => $slug,
            'page' => ct_money_referrer_path(),
            'placement' => $placement === '' ? null : $placement,
            'bot' => $bot ? 1 : 0,
            'country' => $country,
        ), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
        if (!$body) {
            return;
        }
        wp_remote_post(rtrim(CT_MONEY_URL, '/') . '/v1/click', array(
            'blocking' => false,
            'timeout' => 0.5,
            'redirection' => 0,
            'headers' => array('Content-Type' => 'application/json', 'x-ct-key' => CT_MONEY_KEY),
            'body' => $body,
        ));
    } catch (Throwable $e) {
        return;
    }
}
add_action('ta_before_link_redirect', 'ct_money_track_redirect', 10, 3);

function ct_money_registry() {
    $key = 'ct_money_links_v1';
    $map = get_transient($key);
    if (is_array($map)) {
        return $map;
    }
    $response = wp_remote_get(rtrim(CT_MONEY_URL, '/') . '/v1/links', array(
        'timeout' => 1,
        'redirection' => 0,
        'limit_response_size' => 262144,
    ));
    if (is_wp_error($response) || wp_remote_retrieve_response_code($response) !== 200) {
        set_transient($key, array(), 5 * MINUTE_IN_SECONDS);
        return array();
    }
    $entries = json_decode(wp_remote_retrieve_body($response), true);
    if (!is_array($entries)) {
        return array();
    }
    $map = array();
    foreach ($entries as $entry) {
        $slug = $entry['slug'] ?? null;
        $param = $entry['subid_param'] ?? null;
        if (is_string($slug) && is_string($param) && preg_match('/^[a-zA-Z0-9_-]{1,60}$/D', $param)) {
            $map[$slug] = $param;
        }
    }
    set_transient($key, $map, 12 * HOUR_IN_SECONDS);
    return $map;
}

function ct_money_tag_redirect($url, $link) {
    try {
        $slug = ct_money_link_slug($link);
        if (!$slug || !is_string($url)) {
            return $url;
        }
        $param = ct_money_registry()[$slug] ?? null;
        if (!$param) {
            return $url;
        }
        $parts = wp_parse_url($url);
        if (!$parts || empty($parts['host'])) {
            return $url;
        }
        foreach (explode('&', $parts['query'] ?? '') as $pair) {
            if (urldecode(explode('=', $pair, 2)[0]) === $param) {
                return $url;
            }
        }
        $tag = preg_replace('/[^a-z0-9]+/', '-', strtolower(ct_money_referrer_path()));
        $tag = rtrim(substr(trim($tag, '-'), 0, 60), '-');
        return add_query_arg($param, $tag === '' ? 'home' : $tag, $url);
    } catch (Throwable $e) {
        return $url;
    }
}
add_filter('ta_filter_redirect_url', 'ct_money_tag_redirect', 10, 2);
