<?php
/**
 * Plugin Name: ComputerTech Affiliate Money
 * Description: Records anonymous ThirstyAffiliates clicks and adds supported page tags.
 * A tiny footer script marks real clicks: on a trusted click on a /go/ link it adds ctv=1 and from=<page path>
 * to the link, so the hub can tell reader clicks (verified) from raw hits by bots, previews, link checks
 * and WordPress itself (pingbacks). Raw hits are still logged, as verified=0.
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

function ct_money_track_redirect($link, $redirect_url, $redirect_type, $query = null) {
    try {
        $query = is_array($query) ? $query : $_GET;
        $slug = ct_money_link_slug($link);
        if (!$slug) {
            return;
        }
        $ua = is_string($_SERVER['HTTP_USER_AGENT'] ?? null) ? $_SERVER['HTTP_USER_AGENT'] : '';
        $remote = is_string($_SERVER['REMOTE_ADDR'] ?? null) ? $_SERVER['REMOTE_ADDR'] : '';
        $server = is_string($_SERVER['SERVER_ADDR'] ?? null) ? $_SERVER['SERVER_ADDR'] : '';
        $bot = trim($ua) === '' ||
            preg_match('/bot|crawl|spider|slurp|bing|preview|fetch|curl|wget|python|headless|lighthouse|^WordPress\//i', $ua) ||
            ($remote !== '' && ($remote === $server || $remote === '127.0.0.1' || $remote === '::1'));
        $verified = !$bot && isset($query['ctv']) && $query['ctv'] === '1';
        $page = ct_money_referrer_path();
        if ($verified && isset($query['from']) && is_string($query['from'])) {
            $from = wp_unslash($query['from']);
            if (preg_match('~^/[A-Za-z0-9/_.%-]{0,199}$~D', $from)) {
                $page = $from;
            }
        }
        $placement = isset($query['p']) && is_string($query['p'])
            ? substr(sanitize_key(wp_unslash($query['p'])), 0, 80) : '';
        $country = $_SERVER['HTTP_CF_IPCOUNTRY'] ?? null;
        if (!is_string($country) || !preg_match('/^[A-Z]{2}$/D', $country)) {
            $country = null;
        }
        $body = wp_json_encode(array(
            'slug' => $slug,
            'page' => $page,
            'placement' => $placement === '' ? null : $placement,
            'bot' => $bot ? 1 : 0,
            'verified' => $verified ? 1 : 0,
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

/* ThirstyAffiliates' JavaScript redirect resolves reader clicks through admin-ajax.php and never requests /go/,
 * so those clicks fire this hook instead. The clicked link's query string arrives in the qs field. */
function ct_money_track_redirect_ajax($link, $redirect_url, $redirect_type) {
    $query = array();
    if (isset($_POST['qs']) && is_string($_POST['qs'])) {
        parse_str(wp_unslash($_POST['qs']), $query);
    }
    ct_money_track_redirect($link, $redirect_url, $redirect_type, $query);
}
add_action('ta_before_link_redirect_ajax', 'ct_money_track_redirect_ajax', 10, 3);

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
        if (is_string($url)) {
            $url = remove_query_arg(array('ctv', 'from'), $url);
        }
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

/* Marks real clicks: a trusted click (left, middle or keyboard) on a /go/ link on this site gets ctv=1 and the page path. */
function ct_money_click_script() {
    if (is_admin()) {
        return;
    }
    echo "<script>(function(){function m(e){if(!e.isTrusted)return;var p=e.composedPath?e.composedPath():[e.target];for(var i=0;i<p.length;i++){var a=p[i];if(a&&a.tagName==='A'&&a.href){try{var u=new URL(a.href,location.href);if(u.hostname.replace(/^www\\./,'')!=='computertech.co'||!/^\\/go\\//.test(u.pathname))return;u.searchParams.set('ctv','1');u.searchParams.set('from',location.pathname.slice(0,199));a.href=u.href;}catch(x){}return;}}}document.addEventListener('click',m,true);document.addEventListener('auxclick',m,true);})();</script>\n";
}
add_action('wp_footer', 'ct_money_click_script', 99);
