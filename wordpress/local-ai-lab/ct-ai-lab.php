<?php
/**
 * Plugin Name: CT Local AI Lab pages
 * Description: Auto-generates /local-ai-lab/gpu/<slug>/ and /local-ai-lab/model/<slug>/ pages from crowd-measured WebLLM speeds. Pages exist only with 5+ trimmed samples. Also serves OG images, /local-ai-lab/pages.json and /local-ai-lab-sitemap.xml.
 * Version: 1.0.0
 * Author: computertech.co
 *
 * Must-use plugin: drop into wp-content/mu-plugins/. PHP 7.4+, no dependencies.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'CTLAB_VERSION', '1.0.0' );
define( 'CTLAB_MIN_SAMPLES', 5 );
define( 'CTLAB_EXPORT_URL', 'https://ct-crowd.sawyer7123.workers.dev/v1/export' );
define( 'CTLAB_EXPORT_FALLBACK', 'https://cdn.jsdelivr.net/gh/sawyer7123/computertech-data@main/data/measured-speeds.json' );
define( 'CTLAB_GPUS_URL', 'https://cdn.jsdelivr.net/gh/sawyer7123/computertech-data@main/data/gpus.json' );
define( 'CTLAB_CACHE_TTL', 6 * HOUR_IN_SECONDS );
define( 'CTLAB_RETRY_TTL', 30 * MINUTE_IN_SECONDS );
if ( ! defined( 'CTLAB_OG_FALLBACK' ) ) {
	// Used when PHP GD is not available. Upload any 1200x630 PNG here (or define the constant in wp-config.php).
	define( 'CTLAB_OG_FALLBACK', 'https://computertech.co/wp-content/uploads/ct-ai-lab-og-default.png' );
}

/* ------------------------------------------------------------------------
 * Static reference data
 * --------------------------------------------------------------------- */

function ctlab_tests() {
	return array(
		'quick'  => array( 'label' => 'Quick', 'name' => 'SmolLM2 360M', 'slug' => 'smollm2-360m', 'gb' => 0.27, 'vram' => 0.4, 'match' => 'SmolLM2-360M' ),
		'small'  => array( 'label' => 'Small', 'name' => 'Llama 3.2 1B', 'slug' => 'llama-3-2-1b', 'gb' => 0.7, 'vram' => 0.9, 'match' => 'Llama-3.2-1B' ),
		'medium' => array( 'label' => 'Medium', 'name' => 'Llama 3.2 3B', 'slug' => 'llama-3-2-3b', 'gb' => 1.8, 'vram' => 2.3, 'match' => 'Llama-3.2-3B' ),
		'heavy'  => array( 'label' => 'Heavy', 'name' => 'Llama 3.1 8B', 'slug' => 'llama-3-1-8b', 'gb' => 4.5, 'vram' => 5.0, 'match' => 'Llama-3.1-8B' ),
	);
}

/** Bigger models used for the clearly labelled bandwidth estimate. Sizes are 4-bit weights. */
function ctlab_estimate_targets() {
	return array(
		array( 'name' => 'Llama 3.1 8B', 'gb' => 4.5, 'test' => 'heavy' ),
		array( 'name' => 'Qwen 2.5 14B', 'gb' => 8.7 ),
		array( 'name' => 'Qwen 2.5 32B', 'gb' => 19.0 ),
		array( 'name' => 'Llama 3.3 70B', 'gb' => 40.0 ),
	);
}

function ctlab_slugify( $name ) {
	$s = strtolower( (string) $name );
	$s = str_replace( '+', '-plus-', $s );
	$s = preg_replace( '/[^a-z0-9]+/', '-', $s );
	return trim( (string) $s, '-' );
}

function ctlab_test_for_model( $id ) {
	$id = (string) $id;
	foreach ( ctlab_tests() as $key => $t ) {
		if ( stripos( $id, $t['match'] ) !== false ) {
			return $key;
		}
	}
	return null;
}

function ctlab_test_by_slug( $slug ) {
	foreach ( ctlab_tests() as $key => $t ) {
		if ( $t['slug'] === $slug ) {
			return $key;
		}
	}
	return null;
}

/* ------------------------------------------------------------------------
 * Fetching + caching
 * --------------------------------------------------------------------- */

function ctlab_fetch_json( $url ) {
	if ( ! function_exists( 'wp_remote_get' ) ) {
		return null;
	}
	$res = wp_remote_get( $url, array( 'timeout' => 8, 'headers' => array( 'Accept' => 'application/json' ) ) );
	if ( is_wp_error( $res ) || (int) wp_remote_retrieve_response_code( $res ) !== 200 ) {
		return null;
	}
	$json = json_decode( (string) wp_remote_retrieve_body( $res ), true );
	return is_array( $json ) ? $json : null;
}

/**
 * Generic cached getter: transient (6 h) -> remote (primary, fallback) -> last good option.
 * On a failed fetch the last good copy is re-cached for 30 min so we do not hammer remotes.
 */
function ctlab_cached( $key, array $urls, $validator ) {
	$cached = get_transient( 'ctlab_' . $key );
	if ( is_array( $cached ) ) {
		return array( $cached, false );
	}
	$fresh = null;
	foreach ( $urls as $u ) {
		$j = ctlab_fetch_json( $u );
		if ( $j !== null && call_user_func( $validator, $j ) ) {
			$fresh = $j;
			break;
		}
	}
	if ( $fresh !== null ) {
		set_transient( 'ctlab_' . $key, $fresh, CTLAB_CACHE_TTL );
		update_option( 'ctlab_lastgood_' . $key, $fresh, false );
		return array( $fresh, true );
	}
	$last = get_option( 'ctlab_lastgood_' . $key );
	$last = is_array( $last ) ? $last : array();
	set_transient( 'ctlab_' . $key, $last, CTLAB_RETRY_TTL );
	return array( $last, false );
}

function ctlab_raw_export() {
	$r = ctlab_cached(
		'export',
		array( CTLAB_EXPORT_URL, CTLAB_EXPORT_FALLBACK ),
		function ( $j ) {
			return isset( $j['benchmarks'] ) && is_array( $j['benchmarks'] );
		}
	);
	if ( $r[1] ) {
		// New data arrived: run refresh side effects after the index is built.
		$GLOBALS['ctlab_refreshed'] = true;
	}
	return $r[0];
}

function ctlab_raw_gpus() {
	$r = ctlab_cached(
		'gpus',
		array( CTLAB_GPUS_URL ),
		function ( $j ) {
			return isset( $j['gpus'] ) && is_array( $j['gpus'] );
		}
	);
	return $r[0];
}

function ctlab_num( $v ) {
	return ( is_int( $v ) || is_float( $v ) || ( is_string( $v ) && is_numeric( $v ) ) ) ? (float) $v : null;
}

/* ------------------------------------------------------------------------
 * Index: normalized, validated view of the data
 * --------------------------------------------------------------------- */

function ctlab_index( $reset = false ) {
	static $idx = null;
	if ( $idx !== null && ! $reset ) {
		return $idx;
	}
	$tests  = ctlab_tests();
	$export = ctlab_raw_export();
	$gpusj  = ctlab_raw_gpus();

	$info = array();
	if ( isset( $gpusj['gpus'] ) && is_array( $gpusj['gpus'] ) ) {
		foreach ( $gpusj['gpus'] as $g ) {
			if ( ! is_array( $g ) || empty( $g['name'] ) || ! is_string( $g['name'] ) ) {
				continue;
			}
			$info[ ctlab_slugify( $g['name'] ) ] = array(
				'name'  => $g['name'],
				'group' => isset( $g['group'] ) && is_string( $g['group'] ) ? $g['group'] : '',
				'vram'  => isset( $g['vramGB'] ) ? ctlab_num( $g['vramGB'] ) : null,
				'bw'    => isset( $g['bandwidthGBs'] ) ? ctlab_num( $g['bandwidthGBs'] ) : null,
				'kind'  => isset( $g['kind'] ) && is_string( $g['kind'] ) ? $g['kind'] : '',
			);
		}
	}

	$gpus   = array();
	$models = array();
	foreach ( $tests as $k => $t ) {
		$models[ $k ] = array( 'test' => $k, 'slug' => $t['slug'], 'samples' => 0, 'lastSeen' => '', 'gpus' => array() );
	}

	$rows = isset( $export['benchmarks'] ) && is_array( $export['benchmarks'] ) ? $export['benchmarks'] : array();
	foreach ( $rows as $b ) {
		if ( ! is_array( $b ) || empty( $b['gpu'] ) || ! is_string( $b['gpu'] ) || empty( $b['model'] ) || ! is_string( $b['model'] ) ) {
			continue;
		}
		$test = ctlab_test_for_model( $b['model'] );
		$tps  = isset( $b['tokensPerSec'] ) && is_array( $b['tokensPerSec'] ) ? $b['tokensPerSec'] : array();
		$med  = isset( $tps['median'] ) ? ctlab_num( $tps['median'] ) : null;
		$n    = isset( $b['samples'] ) ? (int) ctlab_num( $b['samples'] ) : 0;
		if ( $test === null || $med === null || $med <= 0 || $n <= 0 ) {
			continue;
		}
		$p25  = isset( $tps['p25'] ) ? ctlab_num( $tps['p25'] ) : null;
		$p75  = isset( $tps['p75'] ) ? ctlab_num( $tps['p75'] ) : null;
		$byos = array();
		if ( isset( $b['byOs'] ) && is_array( $b['byOs'] ) ) {
			foreach ( $b['byOs'] as $os => $o ) {
				if ( is_array( $o ) && isset( $o['median'] ) && ctlab_num( $o['median'] ) !== null ) {
					$byos[ (string) $os ] = array(
						'samples' => isset( $o['samples'] ) ? (int) ctlab_num( $o['samples'] ) : 0,
						'median'  => ctlab_num( $o['median'] ),
					);
				}
			}
		}
		$conf = isset( $b['confidence'] ) && in_array( $b['confidence'], array( 'low', 'medium', 'high' ), true ) ? $b['confidence'] : 'low';
		$seen = isset( $b['lastSeen'] ) && is_string( $b['lastSeen'] ) && preg_match( '/^\d{4}-\d{2}-\d{2}$/', $b['lastSeen'] ) ? $b['lastSeen'] : '';
		$slug = ctlab_slugify( $b['gpu'] );
		if ( $slug === '' ) {
			continue;
		}
		$row = array(
			'gpu'        => $b['gpu'],
			'gslug'      => $slug,
			'model'      => $b['model'],
			'test'       => $test,
			'prec'       => stripos( $b['model'], 'q4f16' ) !== false ? 'f16' : 'f32',
			'samples'    => $n,
			'rejected'   => isset( $b['rejectedOutliers'] ) ? max( 0, (int) ctlab_num( $b['rejectedOutliers'] ) ) : 0,
			'median'     => $med,
			'p25'        => $p25 !== null ? $p25 : $med,
			'p75'        => $p75 !== null ? $p75 : $med,
			'prefill'    => isset( $b['prefillTokensPerSec'] ) ? ctlab_num( $b['prefillTokensPerSec'] ) : null,
			'byOs'       => $byos,
			'confidence' => $conf,
			'lastSeen'   => $seen,
		);
		if ( ! isset( $gpus[ $slug ] ) ) {
			$gi            = isset( $info[ $slug ] ) ? $info[ $slug ] : array( 'name' => $b['gpu'], 'group' => '', 'vram' => null, 'bw' => null, 'kind' => '' );
			$gpus[ $slug ] = array( 'slug' => $slug, 'name' => $b['gpu'], 'info' => $gi, 'samples' => 0, 'lastSeen' => '', 'rows' => array() );
		}
		$gpus[ $slug ]['rows'][]   = $row;
		$gpus[ $slug ]['samples'] += $n;
		if ( $seen > $gpus[ $slug ]['lastSeen'] ) {
			$gpus[ $slug ]['lastSeen'] = $seen;
		}
		$models[ $test ]['samples'] += $n;
		if ( $seen > $models[ $test ]['lastSeen'] ) {
			$models[ $test ]['lastSeen'] = $seen;
		}
		// Per model page: one entry per GPU, the precision variant with the most runs.
		$cur = isset( $models[ $test ]['gpus'][ $slug ] ) ? $models[ $test ]['gpus'][ $slug ] : null;
		if ( $cur === null || $n > $cur['samples'] || ( $n === $cur['samples'] && $med > $cur['median'] ) ) {
			$models[ $test ]['gpus'][ $slug ] = $row;
		}
	}
	foreach ( $models as $k => $m ) {
		uasort(
			$models[ $k ]['gpus'],
			function ( $a, $b ) {
				return $b['median'] <=> $a['median'];
			}
		);
	}
	ksort( $gpus );
	$idx = array(
		'updated' => isset( $export['updated'] ) && is_string( $export['updated'] ) ? $export['updated'] : '',
		'gpus'    => $gpus,
		'models'  => $models,
		'info'    => $info,
	);
	$idx['hash'] = md5( (string) wp_json_encode( array( $gpus, $models ) ) );

	if ( ! empty( $GLOBALS['ctlab_refreshed'] ) ) {
		$GLOBALS['ctlab_refreshed'] = false;
		ctlab_after_refresh( $idx );
	}
	return $idx;
}

function ctlab_gpu_qualifies( $slug ) {
	$i = ctlab_index();
	return isset( $i['gpus'][ $slug ] ) && $i['gpus'][ $slug ]['samples'] >= CTLAB_MIN_SAMPLES;
}

function ctlab_model_qualifies( $test ) {
	$i = ctlab_index();
	return $test !== null && isset( $i['models'][ $test ] ) && $i['models'][ $test ]['samples'] >= CTLAB_MIN_SAMPLES;
}

function ctlab_gpu_url( $slug ) {
	return home_url( '/local-ai-lab/gpu/' . $slug . '/' );
}

function ctlab_model_url( $slug ) {
	return home_url( '/local-ai-lab/model/' . $slug . '/' );
}

/** All qualifying pages: list of {type, slug, url, samples, lastmod}. */
function ctlab_pages() {
	$i   = ctlab_index();
	$out = array();
	foreach ( $i['gpus'] as $g ) {
		if ( $g['samples'] >= CTLAB_MIN_SAMPLES ) {
			$out[] = array( 'type' => 'gpu', 'slug' => $g['slug'], 'name' => $g['name'], 'url' => ctlab_gpu_url( $g['slug'] ), 'samples' => $g['samples'], 'lastmod' => $g['lastSeen'] );
		}
	}
	$tests = ctlab_tests();
	foreach ( $i['models'] as $k => $m ) {
		if ( $m['samples'] >= CTLAB_MIN_SAMPLES ) {
			$out[] = array( 'type' => 'model', 'slug' => $m['slug'], 'name' => $tests[ $k ]['name'], 'url' => ctlab_model_url( $m['slug'] ), 'samples' => $m['samples'], 'lastmod' => $m['lastSeen'] );
		}
	}
	return $out;
}

/* ------------------------------------------------------------------------
 * Refresh side effects: IndexNow diff + WP Super Cache purge
 * --------------------------------------------------------------------- */

function ctlab_after_refresh( array $idx ) {
	$urls = array();
	foreach ( ctlab_pages() as $p ) {
		$urls[] = $p['url'];
	}
	sort( $urls );
	$known     = get_option( 'ctlab_known_urls' );
	$known     = is_array( $known ) ? $known : array();
	$new       = array_values( array_diff( $urls, $known ) );
	$set_moved = ( $urls !== $known );
	$old_hash  = get_option( 'ctlab_data_hash' );
	$changed   = ( $old_hash !== $idx['hash'] );

	if ( $set_moved ) {
		update_option( 'ctlab_known_urls', $urls, false );
	}
	if ( $changed ) {
		update_option( 'ctlab_data_hash', $idx['hash'], false );
		update_option( 'ctlab_data_changed', time(), false );
	}
	$hub = home_url( '/local-ai-lab/' );
	if ( $new && function_exists( 'ct_indexnow_submit' ) ) {
		try {
			ct_indexnow_submit( array_merge( $new, array( $hub ) ), false );
		} catch ( \Throwable $e ) { // phpcs:ignore
			// never break page rendering because of IndexNow
		}
	}
	if ( $changed || $set_moved ) {
		$purge = array_unique( array_merge( $urls, array_diff( $known, $urls ), array( $hub ) ) );
		ctlab_purge_cache( $purge, $set_moved );
	}
}

function ctlab_purge_cache( array $urls, $set_moved ) {
	try {
		if ( function_exists( 'wpsc_delete_url_cache' ) ) {
			foreach ( $urls as $u ) {
				wpsc_delete_url_cache( $u );
			}
			return;
		}
		if ( function_exists( 'prune_super_cache' ) && function_exists( 'get_supercache_dir' ) ) {
			$base = trailingslashit( get_supercache_dir() );
			foreach ( $urls as $u ) {
				$path = wp_parse_url( $u, PHP_URL_PATH );
				if ( is_string( $path ) && strpos( $path, '..' ) === false ) {
					prune_super_cache( $base . ltrim( $path, '/' ), true );
				}
			}
			return;
		}
		// Old WPSC without per-URL purge: only clear everything when pages appeared or vanished.
		if ( $set_moved && function_exists( 'wp_cache_clear_cache' ) ) {
			wp_cache_clear_cache();
		}
	} catch ( \Throwable $e ) { // phpcs:ignore
		// ignore
	}
}

/* ------------------------------------------------------------------------
 * Routing
 * --------------------------------------------------------------------- */

add_action( 'init', 'ctlab_init', 20 );
function ctlab_init() {
	add_rewrite_rule( '^local-ai-lab/gpu/([a-z0-9-]+)/?$', 'index.php?ctlab=gpu&ctlab_slug=$matches[1]', 'top' );
	add_rewrite_rule( '^local-ai-lab/model/([a-z0-9-]+)/?$', 'index.php?ctlab=model&ctlab_slug=$matches[1]', 'top' );
	add_rewrite_rule( '^local-ai-lab/og/(gpu|model)/([a-z0-9-]+)\.png$', 'index.php?ctlab=og&ctlab_og=$matches[1]&ctlab_slug=$matches[2]', 'top' );
	add_rewrite_rule( '^local-ai-lab/pages\.json$', 'index.php?ctlab=pages', 'top' );
	add_rewrite_rule( '^local-ai-lab-sitemap\.xml$', 'index.php?ctlab=sitemap', 'top' );
	if ( get_option( 'ctlab_rewrite_version' ) !== CTLAB_VERSION ) {
		flush_rewrite_rules( false );
		update_option( 'ctlab_rewrite_version', CTLAB_VERSION );
	}
	if ( function_exists( 'wp_next_scheduled' ) && ! wp_next_scheduled( 'ctlab_cron_refresh' ) ) {
		wp_schedule_event( time() + 300, 'hourly', 'ctlab_cron_refresh' );
	}
}

// Hourly cron only refetches when the 6 h transient has expired; makes IndexNow pings happen without visitors.
add_action( 'ctlab_cron_refresh', 'ctlab_index' );

add_filter( 'query_vars', 'ctlab_query_vars' );
function ctlab_query_vars( $vars ) {
	$vars[] = 'ctlab';
	$vars[] = 'ctlab_slug';
	$vars[] = 'ctlab_og';
	return $vars;
}

add_filter( 'redirect_canonical', 'ctlab_no_redirect_canonical' );
function ctlab_no_redirect_canonical( $redirect ) {
	return get_query_var( 'ctlab' ) ? false : $redirect;
}

function ctlab_exit() {
	exit;
}

add_action( 'template_redirect', 'ctlab_route', 1 );

// Rank Math's own "*-sitemap.xml" rewrite wins over ours and 404s this URL, so serve it before WP routes the request.
add_action( 'init', function () {
	$path = wp_parse_url( isset( $_SERVER['REQUEST_URI'] ) ? wp_unslash( $_SERVER['REQUEST_URI'] ) : '', PHP_URL_PATH ); // phpcs:ignore
	if ( '/local-ai-lab-sitemap.xml' === $path ) {
		ctlab_serve_sitemap();
	}
}, 99 );

function ctlab_route() {
	$type = (string) get_query_var( 'ctlab' );
	if ( $type === '' ) {
		return;
	}
	$slug = ctlab_slugify( (string) get_query_var( 'ctlab_slug' ) );
	try {
		if ( $type === 'pages' ) {
			ctlab_serve_pages_json();
		} elseif ( $type === 'sitemap' ) {
			ctlab_serve_sitemap();
		} elseif ( $type === 'og' ) {
			ctlab_serve_og( (string) get_query_var( 'ctlab_og' ), $slug );
		} elseif ( $type === 'gpu' && ctlab_gpu_qualifies( $slug ) ) {
			ctlab_render_page( ctlab_gpu_context( $slug ) );
		} elseif ( $type === 'model' && ctlab_model_qualifies( ctlab_test_by_slug( $slug ) ) ) {
			ctlab_render_page( ctlab_model_context( ctlab_test_by_slug( $slug ) ) );
		}
	} catch ( \Throwable $e ) {
		if ( function_exists( 'error_log' ) ) {
			error_log( 'ct-ai-lab: ' . $e->getMessage() ); // phpcs:ignore
		}
	}
	ctlab_404();
}

function ctlab_404() {
	global $wp_query;
	if ( is_object( $wp_query ) && method_exists( $wp_query, 'set_404' ) ) {
		$wp_query->set_404();
	}
	status_header( 404 );
	nocache_headers();
	// Fall through: WordPress template loader picks the theme's 404 template.
}

/* ------------------------------------------------------------------------
 * Text helpers
 * --------------------------------------------------------------------- */

function ctlab_fmt( $v ) {
	$v = (float) $v;
	if ( $v < 10 ) {
		return number_format( $v, 1 );
	}
	return number_format( round( $v ) );
}

function ctlab_runs( $n ) {
	return $n === 1 ? '1 run' : number_format( (int) $n ) . ' runs';
}

function ctlab_date( $ymd ) {
	$t = $ymd ? strtotime( $ymd . ' 12:00:00 UTC' ) : false;
	return $t ? gmdate( 'M j, Y', $t ) : '';
}

/** Deterministic phrase variety per page. */
function ctlab_pick( $seed, array $opts ) {
	return $opts[ abs( crc32( (string) $seed ) ) % count( $opts ) ];
}

function ctlab_meaning( $tps, $seed ) {
	$x    = $tps / 5;
	$secs = 400 / max( 0.1, $tps ); // ~300 words is about 400 tokens
	$sec  = $secs < 10 ? number_format( $secs, 1 ) : number_format( round( $secs ) );
	if ( $tps < 3 ) {
		return sprintf( 'At %s tokens/sec text appears slower than most people read (about 5 tokens/sec), so a 300-word answer takes roughly %s seconds and long replies will test your patience.', ctlab_fmt( $tps ), $sec );
	}
	if ( $tps < 7 ) {
		return sprintf( '%s tokens/sec is close to normal reading pace, which is about 5 tokens/sec. Short answers feel fine, while a 300-word reply needs around %s seconds.', ctlab_fmt( $tps ), $sec );
	}
	if ( $tps < 20 ) {
		return ctlab_pick(
			$seed,
			array(
				sprintf( 'That is about %s times faster than a typical person reads (around 5 tokens/sec), so the words stay ahead of your eyes. A 300-word answer lands in roughly %s seconds.', number_format( $x, 1 ), $sec ),
				sprintf( 'Put simply, the text arrives %s times quicker than you can read it, given that reading pace is near 5 tokens/sec. Expect a 300-word reply in about %s seconds.', number_format( $x, 1 ), $sec ),
			)
		);
	}
	if ( $tps < 50 ) {
		return ctlab_pick(
			$seed,
			array(
				sprintf( 'Reading pace is about 5 tokens/sec, so this is roughly %s times faster than you can follow along. A full 300-word answer is done in about %s seconds.', number_format( $x, 0 ), $sec ),
				sprintf( 'You would finish reading long after the model finishes writing: %s tokens/sec is around %s times human reading pace, and a 300-word reply takes about %s seconds.', ctlab_fmt( $tps ), number_format( $x, 0 ), $sec ),
			)
		);
	}
	return sprintf( 'At %s tokens/sec replies feel close to instant. That is more than %s times faster than reading pace (about 5 tokens/sec), and a 300-word answer is ready in about %s seconds.', ctlab_fmt( $tps ), number_format( floor( $x ) ), $sec );
}

function ctlab_conf_label( $c ) {
	$m = array( 'low' => 'Low', 'medium' => 'Medium', 'high' => 'High' );
	return isset( $m[ $c ] ) ? $m[ $c ] : 'Low';
}

/* ------------------------------------------------------------------------
 * Page contexts (title, description, body HTML, schema)
 * --------------------------------------------------------------------- */

function ctlab_best_row( array $rows ) {
	$order = array_flip( array_keys( ctlab_tests() ) );
	usort(
		$rows,
		function ( $a, $b ) use ( $order ) {
			if ( $a['samples'] !== $b['samples'] ) {
				return $b['samples'] - $a['samples'];
			}
			return $order[ $b['test'] ] - $order[ $a['test'] ];
		}
	);
	return $rows[0];
}

function ctlab_gpu_context( $slug ) {
	$idx   = ctlab_index();
	$g     = $idx['gpus'][ $slug ];
	$tests = ctlab_tests();
	$name  = $g['name'];
	$best  = ctlab_best_row( $g['rows'] );
	$tname = $tests[ $best['test'] ]['name'];
	$url   = ctlab_gpu_url( $slug );

	$answer = sprintf( 'On the %s, %s runs at about %s tokens/sec (%s).', $name, $tname, ctlab_fmt( $best['median'] ), ctlab_runs( $best['samples'] ) );
	$title  = sprintf( '%s local AI speed: %s tok/s on %s (real tests)', $name, ctlab_fmt( $best['median'] ), $tname );
	$desc   = sprintf(
		'%s Measured in real browsers with WebGPU across %s from %s, with outliers trimmed. See every model tested, OS splits and estimates for bigger models.',
		$answer,
		ctlab_runs( $g['samples'] ),
		$name . ' owners'
	);

	return array(
		'type'     => 'gpu',
		'slug'     => $slug,
		'name'     => $name,
		'url'      => $url,
		'title'    => $title,
		'desc'     => $desc,
		'h1'       => $name . ' local AI speed: real tokens/sec measured in browsers',
		'answer'   => $answer,
		'body'     => ctlab_gpu_body( $g, $best ),
		'lastSeen' => $g['lastSeen'],
		'og'       => ctlab_og_url( 'gpu', $slug ),
		'samples'  => $g['samples'],
	);
}

function ctlab_model_context( $test ) {
	$idx   = ctlab_index();
	$m     = $idx['models'][ $test ];
	$t     = ctlab_tests()[ $test ];
	$top   = reset( $m['gpus'] );
	$url   = ctlab_model_url( $m['slug'] );
	$count = count( $m['gpus'] );

	$answer = sprintf( 'The fastest card we have measured on %s is the %s at about %s tokens/sec (%s).', $t['name'], $top['gpu'], ctlab_fmt( $top['median'] ), ctlab_runs( $top['samples'] ) );
	$title  = sprintf( '%s speed by GPU: %d graphics cards ranked by real tokens/sec', $t['name'], $count );
	if ( $count === 1 ) {
		$title = sprintf( '%s speed on the %s: real tokens/sec in the browser', $t['name'], $top['gpu'] );
	}
	$desc = sprintf(
		'How fast does %s run locally? %s Ranked from %s of real in-browser WebGPU tests on %s, outliers trimmed.',
		$t['name'],
		$answer,
		ctlab_runs( $m['samples'] ),
		$count === 1 ? '1 graphics card' : $count . ' graphics cards'
	);
	return array(
		'type'     => 'model',
		'slug'     => $m['slug'],
		'name'     => $t['name'],
		'url'      => $url,
		'title'    => $title,
		'desc'     => $desc,
		'h1'       => $t['name'] . ' local AI speed by graphics card: real tokens/sec',
		'answer'   => $answer,
		'body'     => ctlab_model_body( $test, $m ),
		'lastSeen' => $m['lastSeen'],
		'og'       => ctlab_og_url( 'model', $m['slug'] ),
		'samples'  => $m['samples'],
	);
}

function ctlab_kind_phrase( $kind ) {
	$k = array(
		'desktop-legacy' => 'an older desktop card',
		'desktop'        => 'a desktop graphics card',
		'laptop'         => 'a laptop GPU',
		'unified-memory' => 'a chip with unified memory shared between CPU and GPU',
		'cpu-only'       => 'integrated graphics',
	);
	return isset( $k[ $kind ] ) ? $k[ $kind ] : '';
}

function ctlab_gpu_body( array $g, array $best ) {
	$tests = ctlab_tests();
	$name  = $g['name'];
	$info  = $g['info'];
	$slug  = $g['slug'];
	$h     = '';

	// Intro paragraph built from what we actually know.
	$tested = array();
	foreach ( $g['rows'] as $r ) {
		$tested[ $r['test'] ] = true;
	}
	$nt    = count( $tested );
	$facts = array();
	if ( $info['vram'] ) {
		$facts[] = rtrim( rtrim( number_format( $info['vram'], 1 ), '0' ), '.' ) . ' GB of memory';
	}
	if ( $info['bw'] ) {
		$facts[] = number_format( $info['bw'] ) . ' GB/s of memory bandwidth';
	}
	$kind  = ctlab_kind_phrase( $info['kind'] );
	$intro = ctlab_pick(
		$slug,
		array(
			sprintf( 'Visitors with a %s have shared %s of our in-browser AI test so far, covering %s.', $name, ctlab_runs( $g['samples'] ), $nt === 1 ? 'one of the four test models' : $nt . ' of the four test models' ),
			sprintf( 'These numbers come from %s that %s owners ran on our Local AI Lab page, spread over %s.', ctlab_runs( $g['samples'] ), $name, $nt === 1 ? 'a single test model' : $nt . ' test models' ),
		)
	);
	if ( $facts ) {
		$intro .= ' ' . sprintf( 'The %s is %s with %s, and memory bandwidth is the spec that matters most for how fast a language model writes.', $name, $kind ? $kind : 'a GPU', implode( ' and ', $facts ) );
	}

	$h .= '<p class="ctlab-lead">' . esc_html( $intro ) . '</p>';
	$h .= '<h2>What this speed means for you</h2>';
	$h .= '<p>' . esc_html( ctlab_meaning( $best['median'], $slug ) ) . '</p>';

	// Tables per test.
	$h .= '<h2>Measured speed per test model</h2>';
	foreach ( $tests as $tk => $t ) {
		$rows = array_values(
			array_filter(
				$g['rows'],
				function ( $r ) use ( $tk ) {
					return $r['test'] === $tk;
				}
			)
		);
		if ( ! $rows ) {
			continue;
		}
		$mq  = ctlab_model_qualifies( $tk );
		$h3  = $t['name'] . ' (' . $t['label'] . ' test, about ' . $t['gb'] . ' GB download)';
		$h  .= '<h3>' . ( $mq ? '<a href="' . esc_url( ctlab_model_url( $t['slug'] ) ) . '">' . esc_html( $h3 ) . '</a>' : esc_html( $h3 ) ) . '</h3>';
		$h  .= '<div class="ctlab-tablewrap"><table class="ctlab-table"><thead><tr><th>Precision</th><th>Median</th><th>Middle half of runs</th><th>Runs</th><th>Confidence</th><th>By OS</th></tr></thead><tbody>';
		foreach ( $rows as $r ) {
			$os = array();
			foreach ( $r['byOs'] as $osn => $o ) {
				$os[] = esc_html( $osn ) . ' ' . esc_html( ctlab_fmt( $o['median'] ) ) . ' <span class="ctlab-muted">(' . (int) $o['samples'] . ')</span>';
			}
			$h .= '<tr><td>' . esc_html( $r['prec'] === 'f16' ? '16-bit math (f16)' : '32-bit math (f32)' ) . '</td>'
				. '<td class="ctlab-num">' . esc_html( ctlab_fmt( $r['median'] ) ) . ' <span class="ctlab-unit">tok/s</span></td>'
				. '<td>' . esc_html( ctlab_fmt( $r['p25'] ) . ' to ' . ctlab_fmt( $r['p75'] ) ) . '</td>'
				. '<td>' . (int) $r['samples'] . ( $r['rejected'] ? ' <span class="ctlab-muted">(' . (int) $r['rejected'] . ' trimmed)</span>' : '' ) . '</td>'
				. '<td><span class="ctlab-conf ctlab-conf-' . esc_attr( $r['confidence'] ) . '">' . esc_html( ctlab_conf_label( $r['confidence'] ) ) . '</span></td>'
				. '<td>' . ( $os ? implode( '<br>', $os ) : '<span class="ctlab-muted">n/a</span>' ) . '</td></tr>';
		}
		$h .= '</tbody></table></div>';
		$h .= '<p class="ctlab-note">' . esc_html( ctlab_row_note( $rows, $name, $t['name'] ) ) . '</p>';
	}

	$h .= ctlab_estimate_html( $g );
	$h .= ctlab_compare_html( $g, $best );
	return $h;
}

function ctlab_row_note( array $rows, $gpu, $model ) {
	usort(
		$rows,
		function ( $a, $b ) {
			return $b['samples'] - $a['samples'];
		}
	);
	$r      = $rows[0];
	$spread = $r['median'] > 0 ? ( $r['p75'] - $r['p25'] ) / $r['median'] : 0;
	$s      = '';
	if ( $r['samples'] < 3 ) {
		$s = sprintf( 'Only %s so far for %s on this card, so treat the figure as a first reading rather than a settled number.', ctlab_runs( $r['samples'] ), $model );
	} elseif ( $spread < 0.12 ) {
		$s = sprintf( 'Half of the %s landed between %s and %s tok/s, a tight spread that suggests %s cards behave consistently here.', ctlab_runs( $r['samples'] ), ctlab_fmt( $r['p25'] ), ctlab_fmt( $r['p75'] ), $gpu );
	} elseif ( $spread < 0.35 ) {
		$s = sprintf( 'Results varied a little: the middle half of runs sat between %s and %s tok/s, which is normal once drivers, browsers and power settings differ.', ctlab_fmt( $r['p25'] ), ctlab_fmt( $r['p75'] ) );
	} else {
		$s = sprintf( 'Runs were spread wide, from %s to %s tok/s in the middle half, so your own result may land well above or below the median depending on drivers, browser and power mode.', ctlab_fmt( $r['p25'] ), ctlab_fmt( $r['p75'] ) );
	}
	if ( count( $rows ) > 1 ) {
		$f16 = null;
		$f32 = null;
		foreach ( $rows as $x ) {
			if ( $x['prec'] === 'f16' ) {
				$f16 = $x;
			} else {
				$f32 = $x;
			}
		}
		if ( $f16 && $f32 && $f32['median'] > 0 ) {
			$d  = ( $f16['median'] / $f32['median'] - 1 ) * 100;
			$s .= ' ' . ( abs( $d ) < 5
				? 'The 16-bit and 32-bit builds ran at nearly the same speed.'
				: sprintf( 'The 16-bit build ran %d%% %s than the 32-bit one, which is why the test picks f16 whenever the browser supports it.', (int) round( abs( $d ) ), $d > 0 ? 'faster' : 'slower' ) );
		}
	}
	if ( $r['prefill'] ) {
		$s .= ' ' . sprintf( 'Reading the prompt (prefill) ran at about %s tok/s.', ctlab_fmt( $r['prefill'] ) );
	}
	return $s;
}

function ctlab_estimate_html( array $g ) {
	$tests = ctlab_tests();
	// Base: largest measured test with at least 2 runs, else the best sampled row.
	$base = null;
	foreach ( array_reverse( array_keys( $tests ) ) as $tk ) {
		foreach ( $g['rows'] as $r ) {
			if ( $r['test'] === $tk && $r['samples'] >= 2 && ( $base === null || $r['samples'] > $base['samples'] ) ) {
				$base = $r;
			}
		}
		if ( $base ) {
			break;
		}
	}
	if ( ! $base ) {
		$base = ctlab_best_row( $g['rows'] );
	}
	$bgb     = $tests[ $base['test'] ]['gb'];
	$vram    = $g['info']['vram'];
	$bw      = $g['info']['bw'];
	$measured = array();
	foreach ( $g['rows'] as $r ) {
		$measured[ $r['test'] ] = true;
	}
	$lines = array();
	foreach ( ctlab_estimate_targets() as $tg ) {
		if ( $tg['gb'] <= $bgb || ( isset( $tg['test'] ) && isset( $measured[ $tg['test'] ] ) ) ) {
			continue;
		}
		$est = $base['median'] * $bgb / $tg['gb'];
		if ( $bw ) {
			$est = min( $est, 0.85 * $bw / $tg['gb'] );
		}
		$fits    = $vram ? ( $vram >= $tg['gb'] * 1.15 + 0.5 ) : null;
		$lines[] = array( $tg, $est, $fits );
	}
	if ( ! $lines ) {
		return '';
	}
	$h  = '<h2>Estimate for bigger models</h2>';
	$h .= '<p>' . esc_html(
		sprintf(
			'We have not measured these on the %s. The figures below scale the measured %s result by model size, because each new word means reading the whole model from memory once, so speed falls roughly in line with size%s.',
			$g['name'],
			$tests[ $base['test'] ]['name'],
			$bw ? ' and can never beat the card\'s ' . number_format( $bw ) . ' GB/s bandwidth limit' : ''
		)
	) . '</p>';
	$h .= '<div class="ctlab-tablewrap"><table class="ctlab-table ctlab-est"><thead><tr><th>Model (4-bit)</th><th>Size</th><th>Fits in memory?</th><th>Estimated speed</th></tr></thead><tbody>';
	foreach ( $lines as $l ) {
		list( $tg, $est, $fits ) = $l;
		$fit_txt = $fits === null ? 'Unknown' : ( $fits ? 'Yes' : 'No, it would spill into system RAM and run far slower' );
		$h      .= '<tr><td>' . esc_html( $tg['name'] ) . '</td><td>' . esc_html( number_format( $tg['gb'], 1 ) . ' GB' ) . '</td><td>' . esc_html( $fit_txt ) . '</td>'
			. '<td>' . ( $fits === false ? '<span class="ctlab-muted">not useful</span>' : '<span class="ctlab-est-tag">Estimate</span> ~' . esc_html( ctlab_fmt( $est ) ) . ' tok/s' ) . '</td></tr>';
	}
	$h .= '</tbody></table></div>';
	$h .= '<p class="ctlab-note">Estimates only. Native apps such as Ollama or LM Studio can run faster or slower than a browser, and longer conversations slow things down further.</p>';
	return $h;
}

function ctlab_compare_html( array $g, array $best ) {
	$idx   = ctlab_index();
	$tests = ctlab_tests();
	$cands = array();
	foreach ( $idx['gpus'] as $o ) {
		if ( $o['slug'] === $g['slug'] ) {
			continue;
		}
		$same = null;
		foreach ( $o['rows'] as $r ) {
			if ( $r['test'] === $best['test'] && ( $same === null || $r['samples'] > $same['samples'] ) ) {
				$same = $r;
			}
		}
		if ( $same ) {
			$d = abs( log( $same['median'] / $best['median'] ) );
		} elseif ( $g['info']['bw'] && $o['info']['bw'] ) {
			$d = abs( log( $o['info']['bw'] / $g['info']['bw'] ) ) + 0.5;
		} else {
			continue;
		}
		$cands[] = array( 'd' => $d, 'g' => $o, 'same' => $same );
	}
	if ( ! $cands ) {
		return '';
	}
	usort(
		$cands,
		function ( $a, $b ) {
			return $a['d'] <=> $b['d'];
		}
	);
	$cands = array_slice( $cands, 0, 3 );
	$tname = $tests[ $best['test'] ]['name'];
	$h     = '<h2>How the ' . esc_html( $g['name'] ) . ' compares with similar cards</h2><ul class="ctlab-compare">';
	foreach ( $cands as $c ) {
		$o    = $c['g'];
		$nm   = $o['samples'] >= CTLAB_MIN_SAMPLES ? '<a href="' . esc_url( ctlab_gpu_url( $o['slug'] ) ) . '">' . esc_html( $o['name'] ) . '</a>' : '<strong>' . esc_html( $o['name'] ) . '</strong>';
		if ( $c['same'] ) {
			$pct = (int) round( ( $c['same']['median'] / $best['median'] - 1 ) * 100 );
			if ( abs( $pct ) < 4 ) {
				$rel = 'runs at practically the same speed';
			} elseif ( $pct > 0 ) {
				$rel = sprintf( 'is about %d%% faster', $pct );
			} else {
				$rel = sprintf( 'is about %d%% slower', abs( $pct ) );
			}
			$txt = sprintf( ' %s on %s: %s tok/s from %s.', $rel, $tname, ctlab_fmt( $c['same']['median'] ), ctlab_runs( $c['same']['samples'] ) );
		} else {
			$ob  = ctlab_best_row( $o['rows'] );
			$txt = sprintf( ' has not run %s yet; its best-sampled result is %s tok/s on %s.', $tname, ctlab_fmt( $ob['median'] ), $tests[ $ob['test'] ]['name'] );
		}
		if ( $o['info']['vram'] ) {
			$txt .= sprintf( ' It has %s GB of memory.', rtrim( rtrim( number_format( $o['info']['vram'], 1 ), '0' ), '.' ) );
		}
		$h .= '<li>' . $nm . esc_html( $txt ) . '</li>';
	}
	$h .= '</ul>';
	return $h;
}

function ctlab_model_body( $test, array $m ) {
	$tests = ctlab_tests();
	$t     = $tests[ $test ];
	$list  = array_values( $m['gpus'] );
	$top   = $list[0];
	$n     = count( $list );
	$max   = $top['median'];
	$h     = '';

	// Summary paragraph.
	$p = ctlab_pick(
		$m['slug'],
		array(
			sprintf( 'We have %s of %s from %s, all run inside a normal web browser with WebGPU.', ctlab_runs( $m['samples'] ), $t['name'], $n === 1 ? 'one graphics card' : $n . ' different graphics cards' ),
			sprintf( '%s results from real visitors feed this ranking, covering %s.', ucfirst( ctlab_runs( $m['samples'] ) ), $n === 1 ? 'a single graphics card so far' : $n . ' graphics cards' ),
		)
	);
	if ( $n > 1 ) {
		$last = $list[ $n - 1 ];
		$ratio = $top['median'] / max( 0.1, $last['median'] );
		$p    .= ' ' . ( $ratio >= 1.5
			? sprintf( 'The gap is large: the %s is about %s times faster than the %s, the slowest card on the list.', $top['gpu'], number_format( $ratio, 1 ), $last['gpu'] )
			: sprintf( 'The cards sit fairly close together, with the %s only %d%% ahead of the %s at the bottom of the list.', $top['gpu'], (int) round( ( $ratio - 1 ) * 100 ), $last['gpu'] ) );
		$solid = null;
		foreach ( $list as $r ) {
			if ( $r['samples'] >= CTLAB_MIN_SAMPLES ) {
				$solid = $r;
				break;
			}
		}
		if ( $solid && $solid['gslug'] !== $top['gslug'] ) {
			$p .= ' ' . sprintf( 'Counting only cards with at least %d runs, the %s leads at %s tok/s.', CTLAB_MIN_SAMPLES, $solid['gpu'], ctlab_fmt( $solid['median'] ) );
		}
		$comfy = null;
		foreach ( $list as $r ) {
			if ( $r['median'] >= 10 ) {
				$comfy = $r;
			}
		}
		if ( $last['median'] >= 10 ) {
			$p .= ' ' . sprintf( 'Every card on the list clears a comfortable 10 tokens/sec, even the %s at %s tok/s.', $last['gpu'], ctlab_fmt( $last['median'] ) );
		} elseif ( $comfy ) {
			$p .= ' ' . sprintf( 'For a comfortable 10 tokens/sec or more, the slowest card that still gets there is the %s at %s tok/s.', $comfy['gpu'], ctlab_fmt( $comfy['median'] ) );
		} else {
			$p .= ' None of the tested cards reach 10 tokens/sec yet, so this model feels slow in the browser on everything measured so far.';
		}
	}
	$h .= '<p class="ctlab-lead">' . esc_html( $p ) . '</p>';
	$h .= '<p>' . esc_html( sprintf( 'The %s test downloads about %s GB once and needs roughly %s GB of graphics memory. ', $t['label'], $t['gb'], $t['vram'] ) . ctlab_meaning( $top['median'], $m['slug'] . 'm' ) ) . '</p>';

	// Ranking with CSS bars.
	$h .= '<h2>Ranking by tokens per second</h2><ol class="ctlab-rank">';
	foreach ( $list as $i => $r ) {
		$w    = $max > 0 ? max( 2, round( $r['median'] / $max * 100, 1 ) ) : 0;
		$nm   = ctlab_gpu_qualifies( $r['gslug'] ) ? '<a href="' . esc_url( ctlab_gpu_url( $r['gslug'] ) ) . '">' . esc_html( $r['gpu'] ) . '</a>' : esc_html( $r['gpu'] );
		$h   .= '<li><div class="ctlab-rank-head"><span class="ctlab-rank-n">' . ( $i + 1 ) . '</span><span class="ctlab-rank-name">' . $nm . '</span>'
			. '<span class="ctlab-rank-v">' . esc_html( ctlab_fmt( $r['median'] ) ) . ' <span class="ctlab-unit">tok/s</span></span></div>'
			. '<div class="ctlab-bar" role="presentation"><span style="width:' . esc_attr( (string) $w ) . '%"></span></div>'
			. '<div class="ctlab-rank-meta">' . esc_html( ctlab_runs( $r['samples'] ) . ' · middle half ' . ctlab_fmt( $r['p25'] ) . ' to ' . ctlab_fmt( $r['p75'] ) . ' · ' . $r['prec'] ) . ' · <span class="ctlab-conf ctlab-conf-' . esc_attr( $r['confidence'] ) . '">' . esc_html( ctlab_conf_label( $r['confidence'] ) . ' confidence' ) . '</span></div></li>';
	}
	$h .= '</ol>';

	// Other model pages.
	$others = array();
	foreach ( $tests as $k => $ot ) {
		if ( $k !== $test && ctlab_model_qualifies( $k ) ) {
			$others[] = '<a href="' . esc_url( ctlab_model_url( $ot['slug'] ) ) . '">' . esc_html( $ot['name'] ) . '</a>';
		}
	}
	if ( $others ) {
		$h .= '<p>Other test models with enough results: ' . implode( ', ', $others ) . '.</p>';
	}
	return $h;
}

/* ------------------------------------------------------------------------
 * HTML output
 * --------------------------------------------------------------------- */

function ctlab_render_page( array $ctx ) {
	global $wp_query;
	$GLOBALS['ctlab_ctx'] = $ctx;
	if ( is_object( $wp_query ) ) {
		$wp_query->is_404  = false;
		$wp_query->is_home = false;
	}
	status_header( 200 );
	ctlab_seo_hooks();

	get_header();
	echo ctlab_page_html( $ctx ); // phpcs:ignore -- escaped in builders
	get_footer();
	ctlab_exit();
}

function ctlab_page_html( array $ctx ) {
	$hub = home_url( '/local-ai-lab/' );
	$h   = '<div class="ctlab">' . ctlab_css();
	$h  .= '<nav class="ctlab-crumbs" aria-label="Breadcrumb"><a href="' . esc_url( home_url( '/' ) ) . '">Home</a> / <a href="' . esc_url( $hub ) . '">Local AI Lab</a> / <span>' . esc_html( $ctx['name'] ) . '</span></nav>';
	$h  .= '<p class="ctlab-kicker">Local AI Lab · ' . esc_html( $ctx['type'] === 'gpu' ? 'Graphics card' : 'Test model' ) . ' · ' . esc_html( ctlab_runs( $ctx['samples'] ) ) . '</p>';
	$h  .= '<h1>' . esc_html( $ctx['h1'] ) . '</h1>';
	$h  .= '<div class="ctlab-answer"><span class="ctlab-answer-tag">Short answer</span><p>' . esc_html( $ctx['answer'] ) . '</p></div>';
	$h  .= $ctx['body'];
	$h  .= '<div class="ctlab-cta"><div><p class="ctlab-cta-title">Measure your own PC in about a minute</p><p class="ctlab-muted">One click runs a small AI model in your browser and adds your anonymous result to these pages.</p></div>'
		. '<a class="ctlab-btn" href="' . esc_url( $hub ) . '">Test your own PC</a></div>';
	$h  .= '<p>Want to know which models your hardware can handle at all? Try the <a href="' . esc_url( home_url( '/tools/can-my-pc-run-it/' ) ) . '">Can my PC run it? checker</a>.</p>';
	$h  .= '<h2>How we measure</h2><p class="ctlab-method">Every result comes from a visitor who pressed the test button on our <a href="' . esc_url( $hub ) . '">Local AI Lab</a>. '
		. 'The model runs fully inside the browser through WebLLM on WebGPU, with the same fixed prompt, 256 output tokens and greedy decoding each time, after one warm-up. '
		. 'We record decode speed in tokens per second, reject outliers and show medians with the middle half of runs. Results are anonymous: only the graphics card, coarse OS and browser are kept, never personal data. '
		. 'A page appears once it has at least ' . (int) CTLAB_MIN_SAMPLES . ' trimmed runs.</p>';
	if ( $ctx['lastSeen'] ) {
		$h .= '<p class="ctlab-updated">Last updated ' . esc_html( ctlab_date( $ctx['lastSeen'] ) ) . '</p>';
	}
	$h .= '</div>';
	return $h;
}

function ctlab_css() {
	return '<style id="ctlab-css">'
		. '.ctlab{--void:#04070B;--panel:#0A131B;--panel2:#0D1B25;--line:#16323F;--cyan:#3FE0FF;--cyand:#1B8FAE;--amber:#FFB547;--crimson:#FF4258;--ink:#E8F7FC;--muted:#93AEB9;'
		. 'background:var(--void);color:var(--ink);font:16px/1.6 "Schibsted Grotesk",system-ui,sans-serif;padding:clamp(20px,4vw,48px);border-radius:8px;margin:24px 0;width:100%;flex:1 1 100%;box-sizing:border-box;max-width:1240px;margin-left:auto;margin-right:auto}'
		. '.ctlab *{box-sizing:border-box}'
		. '.ctlab a{color:var(--cyan);text-decoration:underline;text-underline-offset:3px}'
		. '.ctlab a:hover{color:var(--ink)}'
		. '.ctlab h1{font:800 clamp(30px,4.4vw,52px)/1.05 "Schibsted Grotesk",system-ui,sans-serif;letter-spacing:-.02em;color:var(--ink);margin:6px 0 20px}'
		. '.ctlab h2{font:800 clamp(21px,2.4vw,28px)/1.2 "Schibsted Grotesk",system-ui,sans-serif;color:var(--ink);margin:40px 0 12px;padding-top:20px;border-top:1px solid var(--line)}'
		. '.ctlab h3{font:600 18px/1.3 "Schibsted Grotesk",system-ui,sans-serif;color:var(--ink);margin:26px 0 10px}'
		. '.ctlab p,.ctlab li{color:var(--ink);max-width:78ch}'
		. '.ctlab-muted,.ctlab-note,.ctlab-crumbs,.ctlab-updated{color:var(--muted)}'
		. '.ctlab-note{font-size:15px}'
		. '.ctlab-crumbs,.ctlab-kicker,.ctlab-updated,.ctlab-answer-tag,.ctlab-rank-meta,.ctlab-est-tag,.ctlab-conf,.ctlab th{font-family:"IBM Plex Mono",ui-monospace,monospace;letter-spacing:.04em}'
		. '.ctlab-crumbs{font-size:13px}.ctlab-crumbs a{color:var(--muted)}'
		. '.ctlab-kicker{font-size:13px;text-transform:uppercase;color:var(--cyan);margin:18px 0 0}'
		. '.ctlab-lead{font-size:18px}'
		. '.ctlab-answer{background:var(--panel);border:1px solid var(--line);border-left:4px solid var(--amber);border-radius:6px;padding:16px 20px;margin:0 0 24px}'
		. '.ctlab-answer p{margin:4px 0 0;font:italic 500 clamp(20px,2.3vw,26px)/1.35 "EB Garamond",Georgia,serif}'
		. '.ctlab-answer-tag{font-size:12px;text-transform:uppercase;color:var(--amber)}'
		. '.ctlab-tablewrap{overflow-x:auto;border:1px solid var(--line);border-radius:6px;background:var(--panel)}'
		. '.ctlab-table{width:100%;border-collapse:collapse;margin:0;font-size:15px;border:0}'
		. '.ctlab-table th,.ctlab-table td{padding:10px 12px;text-align:left;border:0;border-bottom:1px solid var(--line);vertical-align:top;color:var(--ink);background:transparent}'
		. '.ctlab-table th{font-size:12px;text-transform:uppercase;color:var(--muted);font-weight:500;white-space:nowrap}'
		. '.ctlab-table tr:last-child td{border-bottom:0}'
		. '.ctlab-num{font:400 24px/1 Anton,Impact,sans-serif;color:var(--cyan);white-space:nowrap}'
		. '.ctlab-unit{font:500 12px "IBM Plex Mono",ui-monospace,monospace;color:var(--muted)}'
		. '.ctlab-conf{font-size:12px;text-transform:uppercase;border:1px solid var(--line);border-radius:3px;padding:1px 6px;color:var(--muted);white-space:nowrap}'
		. '.ctlab-conf-high{color:var(--cyan);border-color:var(--cyand)}.ctlab-conf-medium{color:var(--ink)}'
		. '.ctlab-est-tag{font-size:11px;text-transform:uppercase;color:var(--muted);border:1px dashed var(--muted);border-radius:3px;padding:1px 5px;margin-right:6px}'
		. '.ctlab-compare{padding-left:20px}.ctlab-compare li{margin:8px 0}'
		. '.ctlab-rank{list-style:none;padding:0;margin:0}'
		. '.ctlab-rank li{background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:12px 16px;margin:0 0 8px;max-width:none}'
		. '.ctlab-rank-head{display:flex;align-items:baseline;gap:12px}'
		. '.ctlab-rank-n{font:500 13px "IBM Plex Mono",monospace;color:var(--muted);min-width:22px}'
		. '.ctlab-rank-name{flex:1;font-weight:600}'
		. '.ctlab-rank-v{font:400 24px/1 Anton,Impact,sans-serif;color:var(--cyan);white-space:nowrap}'
		. '.ctlab-bar{height:8px;background:var(--void);border-radius:4px;margin:10px 0 8px;overflow:hidden}'
		. '.ctlab-bar span{display:block;height:100%;background:linear-gradient(90deg,var(--cyand),var(--cyan));border-radius:4px}'
		. '.ctlab-rank-meta{font-size:12px;color:var(--muted)}'
		. '.ctlab-cta{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;background:linear-gradient(180deg,var(--panel2),var(--panel));border:1px solid var(--line);border-radius:8px;padding:20px 24px;margin:40px 0 16px}'
		. '.ctlab-cta p{margin:0}.ctlab-cta-title{font-weight:800;font-size:19px}'
		. '.ctlab a.ctlab-btn{display:inline-block;background:var(--cyan);color:#021219;font-weight:800;padding:12px 20px;border-radius:4px;text-decoration:none;white-space:nowrap}'
		. '.ctlab a.ctlab-btn:hover{background:var(--ink);color:#021219}'
		. '.ctlab-method{font-size:15px;color:var(--muted)}'
		. '.ctlab-updated{font-size:13px;text-transform:uppercase;margin-top:20px}'
		. '@media (max-width:600px){.ctlab{border-radius:0;margin:0 -16px;width:calc(100% + 32px)}.ctlab-table{font-size:14px}.ctlab-table th,.ctlab-table td{padding:8px}}'
		. '</style>';
}

/* ------------------------------------------------------------------------
 * SEO: title, meta, canonical, OG/Twitter, JSON-LD, Rank Math integration
 * --------------------------------------------------------------------- */

function ctlab_ctx() {
	return isset( $GLOBALS['ctlab_ctx'] ) && is_array( $GLOBALS['ctlab_ctx'] ) ? $GLOBALS['ctlab_ctx'] : null;
}

function ctlab_rank_math_active() {
	return class_exists( 'RankMath' ) || defined( 'RANK_MATH_VERSION' );
}

function ctlab_seo_hooks() {
	$ctx = ctlab_ctx();
	$t   = function () use ( $ctx ) {
		return $ctx['title'];
	};
	add_filter( 'pre_get_document_title', $t, 999 );
	add_filter(
		'document_title_parts',
		function ( $parts ) use ( $ctx ) {
			return array( 'title' => $ctx['title'] );
		},
		999
	);
	add_filter( 'rank_math/frontend/title', $t, 999 );
	add_filter(
		'rank_math/frontend/description',
		function () use ( $ctx ) {
			return $ctx['desc'];
		},
		999
	);
	add_filter(
		'rank_math/frontend/canonical',
		function () use ( $ctx ) {
			return $ctx['url'];
		},
		999
	);
	add_filter(
		'rank_math/frontend/robots',
		function () {
			return array( 'index' => 'index', 'follow' => 'follow', 'max-snippet' => 'max-snippet:-1', 'max-image-preview' => 'max-image-preview:large' );
		},
		999
	);
	// Rank Math's own schema graph describes the (non-existent) home query; replace with ours.
	add_filter(
		'rank_math/json_ld',
		function () {
			return array();
		},
		999
	);
	add_filter(
		'body_class',
		function ( $c ) {
			$c[] = 'ctlab-page';
			return $c;
		}
	);
	remove_action( 'wp_head', 'rel_canonical' );
	add_action( 'wp_head', 'ctlab_strip_rank_math_og', 0 );
	add_action( 'wp_head', 'ctlab_head', 2 );
	add_action( 'wp_enqueue_scripts', 'ctlab_fonts' );
}

function ctlab_strip_rank_math_og() {
	// We print our own OG/Twitter tags; stop Rank Math printing home-page ones.
	remove_all_actions( 'rank_math/opengraph/facebook' );
	remove_all_actions( 'rank_math/opengraph/twitter' );
}

function ctlab_fonts() {
	wp_enqueue_style( 'ctlab-fonts', 'https://fonts.googleapis.com/css2?family=Anton&family=EB+Garamond:ital,wght@1,500&family=IBM+Plex+Mono:wght@400;500&family=Schibsted+Grotesk:wght@400;600;800&display=swap', array(), null ); // phpcs:ignore
}

function ctlab_head() {
	$c = ctlab_ctx();
	if ( ! $c ) {
		return;
	}
	$o = "\n<!-- ct-ai-lab -->\n";
	if ( ! ctlab_rank_math_active() ) {
		$o .= '<meta name="description" content="' . esc_attr( $c['desc'] ) . '">' . "\n";
		$o .= '<link rel="canonical" href="' . esc_url( $c['url'] ) . '">' . "\n";
		$o .= '<meta name="robots" content="index, follow, max-image-preview:large">' . "\n";
	}
	$meta = array(
		'og:type'        => 'article',
		'og:site_name'   => 'ComputerTech',
		'og:title'       => $c['title'],
		'og:description' => $c['desc'],
		'og:url'         => $c['url'],
		'og:image'       => $c['og'],
		'og:image:width' => '1200',
		'og:image:height' => '630',
		'og:image:alt'   => $c['answer'],
	);
	foreach ( $meta as $k => $v ) {
		$o .= '<meta property="' . esc_attr( $k ) . '" content="' . esc_attr( $v ) . '">' . "\n";
	}
	$tw = array(
		'twitter:card'        => 'summary_large_image',
		'twitter:title'       => $c['title'],
		'twitter:description' => $c['desc'],
		'twitter:image'       => $c['og'],
	);
	foreach ( $tw as $k => $v ) {
		$o .= '<meta name="' . esc_attr( $k ) . '" content="' . esc_attr( $v ) . '">' . "\n";
	}
	$o .= '<script type="application/ld+json">' . wp_json_encode( ctlab_schema( $c ), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG ) . '</script>' . "\n";
	echo $o; // phpcs:ignore -- all parts escaped above
}

function ctlab_schema( array $c ) {
	$hub = home_url( '/local-ai-lab/' );
	$ds  = array(
		'@type'               => 'Dataset',
		'@id'                 => $c['url'] . '#dataset',
		'name'                => $c['h1'],
		'description'         => $c['desc'],
		'url'                 => $c['url'],
		'isAccessibleForFree' => true,
		'creator'             => array( '@type' => 'Organization', 'name' => 'ComputerTech', 'url' => home_url( '/' ) ),
		'variableMeasured'    => array( 'Decode speed (tokens per second)', 'Prefill speed (tokens per second)' ),
		'measurementTechnique' => 'WebLLM in-browser inference on WebGPU with a fixed prompt; outliers trimmed',
		'keywords'            => array( 'local AI', 'LLM benchmark', 'tokens per second', $c['name'] ),
		'image'               => $c['og'],
		'distribution'        => array(
			array( '@type' => 'DataDownload', 'encodingFormat' => 'application/json', 'contentUrl' => CTLAB_EXPORT_FALLBACK ),
		),
	);
	if ( $c['lastSeen'] ) {
		$ds['dateModified'] = $c['lastSeen'];
	}
	$bc = array(
		'@type'           => 'BreadcrumbList',
		'itemListElement' => array(
			array( '@type' => 'ListItem', 'position' => 1, 'name' => 'Home', 'item' => home_url( '/' ) ),
			array( '@type' => 'ListItem', 'position' => 2, 'name' => 'Local AI Lab', 'item' => $hub ),
			array( '@type' => 'ListItem', 'position' => 3, 'name' => $c['name'], 'item' => $c['url'] ),
		),
	);
	return array( '@context' => 'https://schema.org', '@graph' => array( $ds, $bc ) );
}

/* ------------------------------------------------------------------------
 * pages.json + sitemap
 * --------------------------------------------------------------------- */

function ctlab_send_headers( $type ) {
	if ( ! defined( 'DONOTCACHEPAGE' ) ) {
		define( 'DONOTCACHEPAGE', true ); // WP Super Cache: always serve fresh (data is transient-cached anyway)
	}
	status_header( 200 );
	if ( ! headers_sent() ) {
		header( 'Content-Type: ' . $type );
		header( 'Cache-Control: public, max-age=900' );
		header( 'X-Robots-Tag: noindex, follow' );
	}
}

function ctlab_serve_pages_json() {
	$idx   = ctlab_index();
	$pages = array();
	foreach ( ctlab_pages() as $p ) {
		$pages[] = array( 'type' => $p['type'], 'slug' => $p['slug'], 'name' => $p['name'], 'url' => $p['url'], 'samples' => $p['samples'] );
	}
	ctlab_send_headers( 'application/json; charset=utf-8' );
	if ( ! headers_sent() ) {
		header( 'Access-Control-Allow-Origin: *' );
	}
	echo wp_json_encode( array( 'updated' => $idx['updated'], 'minSamples' => CTLAB_MIN_SAMPLES, 'count' => count( $pages ), 'pages' => $pages ), JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT ); // phpcs:ignore
	ctlab_exit();
}

function ctlab_serve_sitemap() {
	ctlab_send_headers( 'application/xml; charset=utf-8' );
	$o = '<?xml version="1.0" encoding="UTF-8"?>' . "\n" . '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' . "\n";
	foreach ( ctlab_pages() as $p ) {
		$o .= "\t<url><loc>" . esc_url( $p['url'] ) . '</loc>' . ( $p['lastmod'] ? '<lastmod>' . esc_html( $p['lastmod'] ) . '</lastmod>' : '' ) . "</url>\n";
	}
	$o .= '</urlset>' . "\n";
	echo $o; // phpcs:ignore
	ctlab_exit();
}

function ctlab_sitemap_lastmod() {
	$last = '';
	foreach ( ctlab_pages() as $p ) {
		if ( $p['lastmod'] > $last ) {
			$last = $p['lastmod'];
		}
	}
	return $last;
}

// Rank Math: append our sitemap to /sitemap_index.xml.
add_filter( 'rank_math/sitemap/index', 'ctlab_rank_math_index' );
function ctlab_rank_math_index( $xml ) {
	try {
		if ( ! ctlab_pages() ) {
			return $xml;
		}
		$lm   = ctlab_sitemap_lastmod();
		$xml .= "\t<sitemap>\n\t\t<loc>" . esc_url( home_url( '/local-ai-lab-sitemap.xml' ) ) . "</loc>\n"
			. ( $lm ? "\t\t<lastmod>" . esc_html( $lm ) . "T00:00:00+00:00</lastmod>\n" : '' ) . "\t</sitemap>\n";
	} catch ( \Throwable $e ) { // phpcs:ignore
		// keep Rank Math index intact
	}
	return $xml;
}

/* ------------------------------------------------------------------------
 * OG images (PHP GD)
 * --------------------------------------------------------------------- */

function ctlab_og_dir() {
	$u = wp_upload_dir( null, false );
	return trailingslashit( $u['basedir'] ) . 'ct-ai-lab/og/';
}

function ctlab_og_url( $type, $slug ) {
	if ( ! function_exists( 'imagecreatetruecolor' ) ) {
		return CTLAB_OG_FALLBACK;
	}
	$v = substr( (string) get_option( 'ctlab_data_hash', '1' ), 0, 8 );
	return home_url( '/local-ai-lab/og/' . $type . '/' . $slug . '.png' ) . '?v=' . rawurlencode( $v );
}

function ctlab_og_data( $type, $slug ) {
	$tests = ctlab_tests();
	if ( $type === 'gpu' && ctlab_gpu_qualifies( $slug ) ) {
		$g = ctlab_index()['gpus'][ $slug ];
		$b = ctlab_best_row( $g['rows'] );
		return array( 'title' => $g['name'], 'big' => ctlab_fmt( $b['median'] ), 'sub' => 'TOKENS/SEC ON ' . strtoupper( $tests[ $b['test'] ]['name'] ) . '  ·  ' . strtoupper( ctlab_runs( $b['samples'] ) ) );
	}
	$test = ctlab_test_by_slug( $slug );
	if ( $type === 'model' && ctlab_model_qualifies( $test ) ) {
		$m   = ctlab_index()['models'][ $test ];
		$top = reset( $m['gpus'] );
		return array( 'title' => $tests[ $test ]['name'], 'big' => ctlab_fmt( $top['median'] ), 'sub' => 'TOKENS/SEC, FASTEST: ' . strtoupper( $top['gpu'] ) . '  ·  ' . count( $m['gpus'] ) . ' CARDS RANKED' );
	}
	return null;
}

function ctlab_serve_og( $type, $slug ) {
	if ( ! in_array( $type, array( 'gpu', 'model' ), true ) ) {
		return;
	}
	$data = ctlab_og_data( $type, $slug );
	if ( ! $data ) {
		return; // -> 404
	}
	if ( ! function_exists( 'imagecreatetruecolor' ) ) {
		if ( ! headers_sent() ) {
			header( 'Location: ' . CTLAB_OG_FALLBACK, true, 302 );
		}
		ctlab_exit();
	}
	$file    = ctlab_og_dir() . $type . '-' . $slug . '.png';
	$changed = (int) get_option( 'ctlab_data_changed', 0 );
	if ( ! file_exists( $file ) || filemtime( $file ) < $changed ) {
		if ( ! ctlab_og_render( $data, $file ) ) {
			return;
		}
	}
	if ( ! defined( 'DONOTCACHEPAGE' ) ) {
		define( 'DONOTCACHEPAGE', true );
	}
	status_header( 200 );
	if ( ! headers_sent() ) {
		header( 'Content-Type: image/png' );
		header( 'Content-Length: ' . filesize( $file ) );
		header( 'Cache-Control: public, max-age=86400' );
	}
	readfile( $file ); // phpcs:ignore
	ctlab_exit();
}

function ctlab_font( $role ) {
	$up    = wp_upload_dir( null, false );
	$fdir  = trailingslashit( $up['basedir'] ) . 'ct-ai-lab/fonts/';
	$lists = array(
		'num'  => array( $fdir . 'Anton-Regular.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf' ),
		'sans' => array( $fdir . 'SchibstedGrotesk-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf', '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf' ),
		'mono' => array( $fdir . 'IBMPlexMono-Medium.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf', '/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf', '/usr/share/fonts/dejavu/DejaVuSansMono.ttf' ),
	);
	if ( ! function_exists( 'imagettftext' ) ) {
		return null;
	}
	foreach ( $lists[ $role ] as $f ) {
		if ( @is_readable( $f ) ) { // phpcs:ignore -- open_basedir may warn
			return $f;
		}
	}
	return null;
}

/** Draw text; TTF when available, else a scaled built-in bitmap font. Returns drawn width. */
function ctlab_og_text( $im, $text, $role, $size, $x, $y, $color, $max_w = 1080 ) {
	$font = ctlab_font( $role );
	if ( $font ) {
		while ( $size > 12 ) {
			$bb = imagettfbbox( $size, 0, $font, $text );
			if ( $bb && ( $bb[2] - $bb[0] ) <= $max_w ) {
				break;
			}
			$size -= 2;
		}
		imagettftext( $im, $size, 0, $x, $y, $color, $font, $text );
		$bb = imagettfbbox( $size, 0, $font, $text );
		return $bb ? $bb[2] - $bb[0] : 0;
	}
	// Bitmap fallback: GD font 5 is 9x15 px; scale it up.
	$text  = preg_replace( '/[^\x20-\x7E]/', '-', $text );
	$w     = max( 1, imagefontwidth( 5 ) * strlen( $text ) );
	$hgt   = imagefontheight( 5 );
	$scale = max( 1, min( $size / $hgt * 1.4, $max_w / $w ) );
	$tmp   = imagecreatetruecolor( $w, $hgt );
	imagesavealpha( $tmp, true );
	imagealphablending( $tmp, false );
	imagefill( $tmp, 0, 0, imagecolorallocatealpha( $tmp, 0, 0, 0, 127 ) );
	imagestring( $tmp, 5, 0, 0, $text, $color );
	imagealphablending( $im, true );
	$dw = (int) round( $w * $scale );
	$dh = (int) round( $hgt * $scale );
	imagecopyresized( $im, $tmp, $x, $y - $dh, 0, 0, $dw, $dh, $w, $hgt );
	imagedestroy( $tmp );
	return $dw;
}

function ctlab_og_render( array $d, $file ) {
	if ( ! wp_mkdir_p( dirname( $file ) ) ) {
		return false;
	}
	$im = imagecreatetruecolor( 1200, 630 );
	if ( ! $im ) {
		return false;
	}
	$void  = imagecolorallocate( $im, 0x04, 0x07, 0x0B );
	$panel = imagecolorallocate( $im, 0x0A, 0x13, 0x1B );
	$line  = imagecolorallocate( $im, 0x16, 0x32, 0x3F );
	$cyan  = imagecolorallocate( $im, 0x3F, 0xE0, 0xFF );
	$deep  = imagecolorallocate( $im, 0x1B, 0x8F, 0xAE );
	$ink   = imagecolorallocate( $im, 0xE8, 0xF7, 0xFC );
	$muted = imagecolorallocate( $im, 0x93, 0xAE, 0xB9 );
	imagefill( $im, 0, 0, $void );
	// Telemetry grid.
	for ( $x = 0; $x < 1200; $x += 60 ) {
		imageline( $im, $x, 0, $x, 630, $panel );
	}
	for ( $y = 0; $y < 630; $y += 60 ) {
		imageline( $im, 0, $y, 1200, $y, $panel );
	}
	imagerectangle( $im, 30, 30, 1169, 599, $line );
	imagefilledrectangle( $im, 30, 30, 39, 599, $cyan );
	// Tick marks bottom right.
	for ( $i = 0; $i < 12; $i++ ) {
		$hh = 10 + ( $i % 4 ) * 8;
		imagefilledrectangle( $im, 900 + $i * 20, 560 - $hh, 906 + $i * 20, 560, $i < 9 ? $deep : $cyan );
	}
	ctlab_og_text( $im, 'LOCAL AI LAB  ·  COMPUTERTECH.CO', 'mono', 20, 80, 100, $muted );
	ctlab_og_text( $im, $d['title'], 'sans', 58, 80, 190, $ink, 1040 );
	$bw = ctlab_og_text( $im, $d['big'], 'num', 190, 74, 430, $cyan, 760 );
	ctlab_og_text( $im, 'tok/s', 'mono', 34, 74 + $bw + 24, 430, $cyan );
	ctlab_og_text( $im, $d['sub'], 'mono', 22, 80, 500, $muted, 1040 );
	ctlab_og_text( $im, 'Measured in real browsers', 'mono', 18, 80, 560, $muted );
	$tmp = $file . '.tmp' . getmypid();
	$ok  = imagepng( $im, $tmp, 6 );
	imagedestroy( $im );
	return $ok && @rename( $tmp, $file ); // phpcs:ignore
}
